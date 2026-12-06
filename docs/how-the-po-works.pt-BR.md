# Como o PO funciona

[English](how-the-po-works.md) · **Português (pt-BR)** · [← Voltar ao README](../README.pt-BR.md)

Quem assina mais de uma IA de código costuma usar uma por vez: queima o modelo mais forte até a cota zerar e só depois troca para a próxima ferramenta. Quando o bug realmente difícil aparece, o melhor modelo já está sem cota.

O `po-ai-team` inverte essa lógica. Ele faz as CLIs de IA que você já assina trabalharem como uma pequena empresa de software: um agente **Product Owner (PO)** planeja, escreve o brief, verifica e commita, enquanto modelos desenvolvedores por nível escrevem o código em jobs headless em segundo plano. Todas as suas cotas trabalham juntas em vez de uma esperar a outra acabar.

---

## 1. O que o agente PO faz de verdade

O **PO** é a conversa onde você diz `"você é o PO"` (ou `"be the PO"`). Qualquer agente que leia `SKILL.md` pode ser o PO — Claude Code e Antigravity foram testados na v1, e a mesma pasta da skill funciona em outros agentes.

O PO é dono de:
- **Requisitos:** transformar seu pedido em especificações exatas antes de qualquer linha de código.
- **Briefs:** dar a cada job tudo o que o dev precisa para não adivinhar nem parar no meio fazendo perguntas.
- **Verificação:** rodar testes, builds e smoke checks de verdade — nunca aceitar "tudo verde" no relatório sem conferir.
- **Commits locais e log de passagem de bastão:** commitar trabalho verificado localmente (nunca dar push nem merge sem você) e registrar um log curto para qualquer sessão retomar rápido.

### A regra dura: o PO nunca programa

Na conversa do PO, ele **nunca escreve código de aplicação**. Existem apenas dois limites estritos em volta dessa regra:

1. **Única exceção — retoque de verificação:** Durante a verificação, o PO pode corrigir na hora um detalhe pequeno que não é desenvolvimento **somente** se for **até ~10 linhas, em um único arquivo e sem lógica nova** (sem `if`, loop, função ou teste novo — apenas restaurar um valor aprovado, corrigir um typo ou ajustar uma linha de config/estilo). Todo retoque entra no log de passagem de bastão (`PO fixed: ...` / `PO corrigiu: ...`). Passou disso — ou bateu dúvida se é lógica — volta para um dev (`junior` basta).
2. **Quando o modelo do próprio PO precisa programar:** Mesmo em último caso, o modelo do PO nunca programa dentro da conversa do PO. Ele é despachado como um job headless separado (`dispatch.mjs`), e só o relatório volta para o chat do PO.

---

## 2. A empresinha e os 4 níveis

Ser PO é um **papel**, não um nível. Todo modelo de código ao qual você tem acesso — inclusive os da própria ferramenta do PO — entra numa escada de quatro níveis em `~/.po-ai-team/team.json`:

| Nível | Metáfora da empresa | O que faz |
|---|---|---|
| `junior` | O estagiário fazendo volume | Leitura em massa, edições repetitivas, protótipos, tarefas pequenas bem fechadas e testar se a documentação do projeto está clara o suficiente. |
| `mid` | O dev do dia a dia | Padrão para a maioria das features. |
| `senior` | O dev sênior (quando aperta) | Refactors complexos em vários arquivos, bugs difíceis, segurança ou assumir depois que o `mid` falha duas vezes na mesma tarefa. |
| `principal` | O "dragão de estimação" / tech lead de 60 anos de casa | Nível máximo e escasso — só é chamado quando o negócio fica sério: depois que o `senior` falha duas vezes ou fica sem cota, ou de cara em arquitetura crítica/segurança (o PO avisa você antes). |

Dois formatos funcionam muito bem:
- **PO forte (ex.: Claude Code como PO, Antigravity/Codex como devs):** Modelos que dividem a conta do PO ficam marcados com `po_quota: true` no `team.json`. O `team.mjs next` pula esses modelos automaticamente para manter o chat do PO vivo, usando-os só em último caso (avisando você antes, ou em trechos autônomos só se `allow_po_model_autonomous: true`).
- **PO mais barato + "dragão de estimação" como dev (ex.: um modelo `mid` como PO e um modelo topo de linha no `principal` via outra CLI):** O dragão vira um membro normal do time no nível `principal`, chamado apenas quando a barra esquentar. *(O setup avisa se você escolher um `junior` como PO, porque modelos muito fracos costumam verificar mal, e sugere pelo menos `mid`.)*

---

## 3. Por que isso faz a cota render mais

- **Cotas em paralelo:** A conversa do PO consome poucos tokens enquanto CLIs devs mais baratas gastam suas próprias cotas separadas na parte pesada de edição e iteração.
- **Contexto enxuto do PO:** O `SKILL.md` é curto, o PO só carrega os `providers/<tool>.md` das ferramentas presentes no seu `team.json`, e ao fim de cada job lê o `report.md` e o final do `log.txt` em vez de diffs enormes.
- **PO em modelo mais barato e modo cota baixa:** Rodar o PO num modelo intermediário (como Claude Sonnet em vez de Opus/Fable) faz cotas apertadas durarem muito mais. Se você avisar que a cota do PO está quase acabando, ele entra em **modo cota baixa** — delega a verificação pesada (rodar suítes grandes, inspecionar diffs) para um dev `mid` ou `senior` e reserva a própria cota só para decidir e commitar.
- **Trabalho simultâneo de verdade:** Tarefas só de leitura/pesquisa rodam junto com qualquer outra. Duas tarefas que escrevem código rodam juntas somente quando seus briefs declaram arquivos disjuntos; na dúvida, o PO espera.

---

## 4. O loop de uma feature (passo a passo)

Para cada feature ou refactor, o PO segue sete passos disciplinados:

1. **Lista de requisitos (`docs/`):** Escreve uma especificação curta com valores exatos (textos, limites, rotas, cores, schemas) e `Status: approved` confirmado por você antes de qualquer código. Se você delegar aprovação, o PO marca `Status: approved by PO under delegation — please review`.
2. **Linha de base antes de mudar:** Sempre que um job disser "X não pode mudar" (por exemplo, visual ou saída de CLI durante um refactor), o PO captura uma linha de base mensurável antes — screenshots, estilos computados ou saída de comando — para comparar de verdade depois.
3. **Brief (`.po-ai-team/jobs/<job>/brief.md`):** Aponta para a lista de requisitos em vez de repeti-la, e traz:
   - Dados exatos já levantados pelo PO (o dev não adivinha).
   - **Regra de ouro:** o que precisa ficar idêntico e como será conferido.
   - **Zonas proibidas:** pastas de config, dependências, a porta/servidor que o PO está usando e git commit/push/merge.
   - **Escopo editável:** arquivos/pastas exatos que o dev pode tocar (obrigatório para escritas em paralelo).
   - **Comandos de checagem exatos** com: *"Rode estes comandos e cole a saída real no `report.md`."*
   - **Regra de valores exatos:** *"Mantenha os valores aprovados exatos; registre qualquer pequeno desvio com justificativa."*
   - **Conferência direta da saída:** *"Quando um processo terminar, confira os arquivos de saída diretamente."*
   - **Entregáveis:** arquivos esperados + `<job>/report.md`.
4. **Escolher, despachar e vigiar:**
   ```text
   node <skill-dir>/scripts/team.mjs next --tier mid
   node <skill-dir>/scripts/dispatch.mjs --tool <tool> --model <variant> --brief <brief> --job <job-dir>
   node <skill-dir>/scripts/watch.mjs --job <job-dir> --stall-min 15
   ```
   O `watch.mjs` acompanha o PID real da CLI dev (mais um `--busy-file` opcional para builds longos e silenciosos — nunca casa um runtime genérico como `node`, que bateria no próprio servidor do PO).
5. **Verificar de verdade:** Lê o `report.md` e o final do `log.txt`, **para qualquer servidor do PO antes de rodar o build**, roda testes/build/smoke checks de verdade, confere o código de saída de cada passo separado (**nunca** encadeia build com commit via pipe tipo `build | grep && commit`), compara com a linha de base e, se houver deploy, confere a rota/arquivo no ar.
6. **Commit local:** Commita localmente as mudanças verificadas. Nunca dá push nem merge sem você pedir.
7. **Log de passagem de bastão (`docs/handoff/<AAAA-MM-DD>-po-log.md`):** Adiciona uma entrada por job (job, modelo usado, retoques do PO, hash do commit, próximos passos). Isso sobrevive a compactações de contexto e deixa qualquer sessão nova retomar em segundos.

---

## 5. Escalonamento, travamento e troca por cota

Quando o `watch.mjs` termina, o PO reage direto ao código de saída:

| Status | Exit | Ação do PO |
|---|---|---|
| `FINISHED` | `0` | Confere `report.md`, final do log e roda os testes reais. |
| `QUOTA` | `3` | Roda `team.mjs mark <tool:id> quota --reason "..." [--until <ISO>]`, chama `team.mjs next --tier <mesmo-nível>` (pega **mesmo nível primeiro** em outra ferramenta ou cota separada, só sobe nível se não houver parecido) e relança com `--continue`. |
| `BILLING` | `9` | Marca `<tool:id>` como `billing` (`team.mjs mark <tool:id> billing --reason "..."`), avisa qual conta/cobrança conferir (por exemplo, créditos da API/Console vs. assinatura), escolhe o próximo via `team.mjs next` e relança com `--continue`. |
| `NO_ACCESS` | `4` | Marca `<tool:id>` como `unavailable` na hora, escolhe o próximo via `team.mjs next` e relança com `--continue`. |
| `STALLED` | `2` | O vigia matou a árvore de processos travada. O PO olha `git status`, roda testes e relança com `--continue`. |
| `ERROR` | `1` | Saída com código diferente de zero ou erro de login. Olha o final do log; se pediu login, pede para você logar; senão inspeciona a árvore e relança com `--continue`. |

Três travas valem para toda recuperação:
- **Nunca recomeçar do zero:** Toda retomada após troca de cota ou travamento usa `--continue`, que acrescenta *"Continue from the current working tree; do not start over."*
- **Regra das duas falhas:** Depois de duas falhas (travamentos ou verificações reprovadas) na mesma tarefa num nível, o PO sobe um nível em vez de repetir igual.
- **Tudo esgotado (`team.mjs next` sai `6` / `NONE`):** O PO para num ponto seguro, atualiza o log de passagem de bastão com o feito e o que falta e avisa você (incluindo horários de retorno de cota, se informados). Assim que o `quota_until` de um modelo passa, o `team.mjs next` volta a considerá-lo disponível automaticamente.

---

## 6. Exemplo do começo ao fim

Imagine que você está construindo um dashboard web de rastreamento de tarefas (Node/React) e quer **adicionar Filtros Salvos com Exportação CSV e refatorar o componente de cabeçalho da tabela** sem alterar o layout existente.

### Passo 1 — Requisitos aprovados e linha de base
O PO escreve `docs/requirements/saved-filters.md` com valores exatos:
- Até `10` filtros salvos por workspace, persistidos via `POST /api/filters` e `GET /api/filters`.
- Texto do botão `"Exportar CSV"`, colunas `id,title,status,assignee,updated_at`.
- Fundo do cabeçalho `#111827`, texto `#F9FAFB` (contraste ≥ 12:1).
- Linha no topo: `Status: approved` (depois da sua revisão e OK).

Como o cabeçalho será refatorado com a exigência de "layout não pode mudar", o PO captura uma **linha de base** antes de qualquer dev encostar no código: screenshots em desktop/mobile, altura computada (`56px`) e cores de texto, mais a saída atual do `npm test`.

### Passo 2 — Escrevendo o brief (e rodando uma auditoria em paralelo)
O PO cria `.po-ai-team/jobs/job-01/brief.md` apontando para `docs/requirements/saved-filters.md`:

```markdown
## Escopo (edições permitidas)
- src/components/TableHeader.tsx
- src/components/SavedFiltersBar.tsx
- src/routes/api/filters.ts
- src/routes/api/export.ts
- tests/filters.test.ts

## Regra de ouro
O layout atual do cabeçalho da tabela e a altura (56px) em desktop e mobile
precisam permanecer idênticos à linha de base. O PO vai comparar estilos
computados e screenshots.

## Zonas proibidas
- Não editar package.json, lockfiles ou arquivos de configuração.
- Não subir servidor na porta 3000 (usada pelo preview do PO).
- Não rodar git commit, push ou merge.

## Checagens (rode e cole a saída real no report.md)
- npm test
- npm run typecheck
- npm run build
Mantenha os valores aprovados exatos; registre qualquer desvio com motivo.
Quando um processo terminar, confira os arquivos de saída diretamente.
```

Enquanto um dev `mid` começa o `job-01`, o PO também solta um job pequeno só de leitura num `junior` (`job-02`) para conferir se `docs/ui-conventions.md` bate com os componentes — uma tarefa barata que já encontra uma regra de espaçamento desatualizada na doc sem mexer em nenhum arquivo de código.

### Passo 3 — Cota esgotada no meio do job → troca sem perder nada
Com 12 minutos de `job-01`, o primeiro modelo `mid` bate em `429 RESOURCE_EXHAUSTED`. O `watch.mjs` sai com código `3` (`QUOTA`).

O PO não entra em pânico e não descarta a árvore de trabalho:
1. Marca o primeiro modelo como `quota` no `team.json`.
2. Chama `team.mjs next --tier mid`, que escolhe outro modelo `mid` em uma **segunda ferramenta** (mesmo nível primeiro!).
3. Roda `dispatch.mjs --continue` com o mesmo brief. O segundo dev enxerga os arquivos já escritos no disco, conclui a rota restante e os testes e grava `.po-ai-team/jobs/job-01/report.md`.

### Passo 4 — Verificação encontra bugs reais mesmo com testes verdes
O `report.md` reporta `npm test` e `npm run typecheck` todos verdes. O PO verifica mesmo assim:
1. Para o próprio servidor de preview na porta 3000 para não disputar porta ou lock com o build.
2. Roda `npm test`, `npm run typecheck` e `npm run build` **como comandos separados**, conferindo cada código de saída — nunca `npm run build | grep "Built" && git commit`, que commitaria um build quebrado silenciosamente se o `grep` retornasse `0`.
3. Sobe a versão buildada e compara com a linha de base:
   - **Bug 1 (pego pela linha de base):** O cabeçalho refatorado usou texto `#9CA3AF` em vez do `#F9FAFB` aprovado, derrubando o contraste. É uma troca de 1 linha de valor sem lógica nova — o PO aplica o retoque direto e registra `PO corrigiu: restaurou cor aprovada #F9FAFB no texto em src/components/TableHeader.tsx`.
   - **Bug 2 (pego pelo smoke check):** Clicar em `"Exportar CSV"` logado redireciona para `/login` porque o middleware da rota esperava um header que o link de download não enviou. Isso exige lógica nova, então o PO **não encosta** — escreve um brief curto de correção (`job-03`) para um dev `mid`, inspeciona o `.csv` gerado diretamente e confirma testes e build passando.

### Passo 5 — Commit local e log de passagem de bastão
O PO commita a feature verificada localmente (nunca dá push sem seu OK) e adiciona uma entrada em `docs/handoff/2026-12-03-po-log.md` com os jobs, modelos usados (incluindo a troca por cota), o retoque de 1 linha e o hash do commit.

---

## 7. Dica: Use PRs empilhados ao entregar várias features em sequência

Quando o time do PO entrega mais rápido do que um humano revisa uma branch gigante, empilhe PRs pequenos:

1. Crie `feat/saved-filters-api` a partir de `main` → o PO finaliza e verifica → abra o **PR #1** para `main`.
2. Crie `feat/saved-filters-ui` a partir de `feat/saved-filters-api` → o PO continua entregando enquanto o PR #1 aguarda revisão → abra o **PR #2** apontando para `feat/saved-filters-api`.
3. Quando o PR #1 entrar em `main`, faça rebase de `feat/saved-filters-ui` em `main` e mude a base do PR #2 para `main`.

Cada PR fica curto, fácil de revisar, e o time nunca fica parado esperando um merge.
