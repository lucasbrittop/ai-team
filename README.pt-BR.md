# po-ai-team

[English](README.md) · **Português (pt-BR)** · **[Leia o guia: Como o PO funciona →](docs/how-the-po-works.pt-BR.md)**

Transforme as IAs de código que você já assina em uma pequena empresa de software: um agente Product Owner (PO) planeja, escreve o brief, verifica os resultados reais e commita localmente — e **nunca programa**. Modelos mais baratos escrevem o código por nível, enquanto os seus modelos mais fortes ficam guardados para quando a barra esquentar. Quando uma ferramenta bate na cota, o PO troca para outro modelo do mesmo nível e continua direto de onde parou na árvore de trabalho atual.

Funciona como **plugin do Claude Code** e como **`SKILL.md` portátil** para qualquer agente que aceite skills. Zero dependências npm; roda em Windows, macOS e Linux (Node.js ≥ 18).

---

## Para quem é

O `po-ai-team` foi feito para quem tem **cota apertada** — seja porque paga um plano básico do próprio bolso, seja porque está no fim do mês tentando **fazer a cota render mais**.

- Em vez de queimar a sua IA mais forte até zerar em tarefa braçal e só depois pular para a próxima ferramenta, **todas as suas cotas trabalham juntas** ao mesmo tempo.
- Funciona muito bem mesmo se você só tiver **uma** CLI de código além da principal (por exemplo, Claude Code + Antigravity). Ter mais ferramentas é bônus.
- Se você tem cota de sobra e nunca sente limite, provavelmente não precisa disso.

---

## Como a empresinha funciona

O **PO** é um **papel**, não um nível — qualquer agente pode ser o PO. O PO conhece as regras de negócio e o projeto, escreve os briefs, confere os testes e builds de verdade e sobe commits locais, mas **nunca escreve código** (a única exceção é um retoque de verificação registrado no log de até ~10 linhas, em um único arquivo e sem lógica nova; mesmo quando o modelo do próprio PO precisa programar em último caso, ele roda em outra sessão headless).

Cada modelo de código que você tem acesso entra numa escada de quatro níveis:

| Nível | Papel na empresa | Quando o PO chama |
|---|---|---|
| `junior` | Estagiário fazendo volume | Leitura em massa, edições repetitivas, protótipos, tarefas pequenas e testar se a documentação está clara o suficiente. |
| `mid` | Dev do dia a dia | Padrão para a maioria das features. |
| `senior` | Dev sênior (quando aperta) | Refactors complexos em vários arquivos, bugs difíceis, segurança ou depois que o `mid` falha duas vezes na mesma tarefa. |
| `principal` | O "dragão de estimação" / tech lead de 60 anos de casa | Nível máximo e escasso — só entra quando o negócio fica sério (depois que o `senior` falha duas vezes ou fica sem cota, ou de cara em arquitetura crítica/segurança avisando você antes). |

> **Dica de cota:** Rode a sessão do PO em um modelo mais barato (por exemplo, Claude Sonnet em vez de Opus ou Fable) quando a cota apertar. Se a cota do PO estiver quase acabando, avise — ele entra em **modo cota baixa**, delega a verificação pesada para um dev `mid` ou `senior` e guarda a própria cota só para decidir e commitar.

**Conversas:** Correções voltam para a mesma conversa do dev (`--resume-from`) em vez de reler o repositório inteiro, e as conversas criadas pelo `po-ai-team` podem ser apagadas automaticamente ao final de cada feature (ou mediante confirmação via `cleanup.mjs`).

Quer o passo a passo completo, as lições reais de uso e um exemplo do começo ao fim? Leia **[Como o PO funciona](docs/how-the-po-works.pt-BR.md)**.

---

## Instalação

### Claude Code (recomendado — testado como PO)

```text
/plugin marketplace add lucasbrittop/po-ai-team
/plugin install po-ai-team@po-ai-team
```

Depois rode `/po-ai-team:setup` para detectar suas ferramentas e montar o time.

*(Instalação manual da skill no Claude Code: copie `skills/po-ai-team/` para `~/.claude/skills/po-ai-team/` para uso global ou `.claude/skills/po-ai-team/` em um projeto.)*

### Outros agentes (`SKILL.md` portátil)

Copie a pasta `skills/po-ai-team/` deste repositório para a pasta de skills do seu agente. A skill funciona sozinha (scripts, catálogo e manuais das ferramentas ficam todos dentro de `skills/po-ai-team/`).

| Agente | Situação como PO | Copie `skills/po-ai-team/` para | Documentação |
|---|---|---|---|
| **Antigravity CLI (`agy`)** | **Testado como PO** | Global: `~/.gemini/config/skills/po-ai-team/`<br>Projeto: `.agents/skills/po-ai-team/` | [Docs da Antigravity CLI](https://antigravity.google/docs/cli) |
| **OpenAI Codex CLI (`codex`)** | Ainda não testado como PO | Global: `~/.codex/skills/po-ai-team/` ou `~/.agents/skills/po-ai-team/`<br>Projeto: `.agents/skills/po-ai-team/` | [Docs da Codex CLI](https://developers.openai.com/codex/cli/) |
| **Grok Build CLI (`grok`)** | Ainda não testado como PO | Global: `~/.grok/skills/po-ai-team/` ou `~/.agents/skills/po-ai-team/`<br>Projeto: `.grok/skills/po-ai-team/` ou `.agents/skills/po-ai-team/` | [Docs da Grok CLI](https://docs.x.ai/docs/cli) |
| **GitHub Copilot CLI (`copilot`)** | Ainda não testado como PO | Global: `~/.copilot/skills/po-ai-team/` ou `~/.agents/skills/po-ai-team/`<br>Projeto: `.github/skills/po-ai-team/` ou `.agents/skills/po-ai-team/` | [Docs da Copilot CLI](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-copilot-cli) |
| **Qwen Code (`qwen`)** | Ainda não testado como PO | Projeto: `.qwen/skills/po-ai-team/` (para caminhos globais e regras de descoberta, confira a doc) | [Docs do Qwen Code](https://github.com/QwenLM/qwen-code) |
| **Cursor CLI (`cursor`)** | Ainda não testado como PO | Global: `~/.cursor/skills/po-ai-team/` ou `~/.agents/skills/po-ai-team/`<br>Projeto: `.cursor/skills/po-ai-team/` ou `.agents/skills/po-ai-team/` | [Docs da Cursor CLI](https://docs.cursor.com/cli/overview) |
| **OpenCode (`opencode`)** | Ainda não testado como PO | Global: `~/.config/opencode/skills/po-ai-team/` ou `~/.agents/skills/po-ai-team/`<br>Projeto: `.opencode/skills/po-ai-team/` ou `.agents/skills/po-ai-team/` | [Docs do OpenCode](https://opencode.ai/docs/cli/) |

**Testados como PO na v1:** Claude Code e Antigravity. Os demais agentes **ainda não foram testados como PO**, mas todas as 8 ferramentas têm manuais headless e entradas no catálogo para atuar como devs.

---

## Primeiro uso

**O setup é feito uma única vez por máquina.** O arquivo do seu time (`~/.po-ai-team/team.json`) é compartilhado por todos os projetos, chats e agentes — você não precisa repetir o setup em cada repositório (rode novamente só quando quiser atualizar).

1. **Rode o setup:**
   - No Claude Code: `/po-ai-team:setup`
   - Em qualquer outro agente: diga `"configura meu time"` (ou `"configure my team"`).
2. **O que o setup faz:**
   - Roda o `setup.mjs` para detectar CLIs instaladas no `PATH` e nos caminhos conhecidos de cada sistema operacional (por exemplo, `%LOCALAPPDATA%\agy\bin\agy.exe` no Windows, onde o `agy` não entra no `PATH`) e sonda em paralelo as famílias ativas de modelos em modo seguro (`Reply with only the word OK`).
   - Pergunta só o que não dá para detectar: rótulo do plano, consentimento de modo autônomo por ferramenta, se o modelo do PO pode rodar sozinho e se algum modelo que respondeu não está no seu plano.
   - Salva o organograma em `~/.po-ai-team/team.json` (compartilhado entre todos os projetos e agentes; editável à mão; basta re-rodar o setup quando quiser atualizar).
3. **Comece uma sessão como PO:**
   - Diga `"você é o PO"`, `"be the PO"` ou `"usa o time"` e descreva a feature.
   - O PO escreve uma lista de requisitos para você aprovar, cria o brief em `.po-ai-team/jobs/<job>/brief.md`, despacha um modelo dev, vigia travamento e cota, confere os resultados reais, commita localmente e registra o log de passagem de bastão.

---

## Ferramentas suportadas e catálogo de modelos

> **Aviso importante:** Nomes de modelos mudam todo mês. O setup **sempre sonda** as suas CLIs instaladas antes de colocar um modelo no time — um modelo listado aqui (ou até listado pelo comando `models` da própria CLI) **não** é prova de que o seu plano consegue rodá-lo.

As tabelas abaixo vão do mais fraco para o mais forte (`junior` → `principal`) por ferramenta e são geradas diretamente de `skills/po-ai-team/data/models.json`.

<!-- models:start -->
*Atualizado em 2026-12-03 — ✅ CLI = conferido rodando a CLI · 📄 docs = da documentação oficial.*

### Antigravity CLI — Google

[Manual da ferramenta](skills/po-ai-team/providers/agy.md) · [Documentação oficial](https://antigravity.google/docs/cli)

| Modelo | Nível | Pra que serve | Conferido |
|---|---|---|---|
| **Gemini 4 Hydrogen** (`gemini-4-hydrogen`) | `junior` | Rápido e barato para tarefas pequenas, leitura em massa e testar se a documentação basta. | ✅ CLI (2026-12-03) |
| **Gemini 4 Neon** (`gemini-4-neon`) | `mid` | Melhor equilíbrio e padrão para features; fez todos os jobs principais em 10–40 min com relatórios honestos. | ✅ CLI (2026-12-03) |
| **Gemini Pro Orchestrator Neon** (`gemini-pro-orchestrator-neon`) | `senior` | Orquestrador Neon que roda uma fase inteira e pode bater na cota semanal no meio do job. | ✅ CLI (2026-12-03) |
| **Claude Sonnet 5.5 (via agy)** (`claude-sonnet-5-5`) | `senior` | Bom fallback senior na cota separada de Claude do Antigravity quando modelos mid travam ou zeram. | ✅ CLI (2026-12-03) |
| **Gemini 4 Carbon** (`gemini-4-carbon`) | `principal` | Modelo Gemini de topo, raramente necessário; não está em todo plano — o setup confere o acesso. | ✅ CLI (2026-12-03) |
| **Gemini Pro Orchestrator (Carbon)** (`gemini-pro-orchestrator`) | `principal` | Orquestrador Carbon que roda uma fase inteira e pode bater na cota semanal no meio do job; não está em todo plano. | ✅ CLI (2026-12-03) |
| **Claude Opus 5.5 (via agy)** (`claude-opus-5-5`) | `principal` | Modelo pesado do Claude via agy para bugs difíceis e arquitetura quando o senior falha. | ✅ CLI (2026-12-03) |
| **Gemini Pro Orchestrator Argon** (`gemini-pro-orchestrator-argon`) *(descontinuado)* | `mid` | Orquestrador Argon descontinuado que roda uma fase inteira e pode bater na cota semanal no meio do job. | ✅ CLI (2026-12-03) |

### OpenAI Codex CLI — OpenAI

[Manual da ferramenta](skills/po-ai-team/providers/codex.md) · [Documentação oficial](https://developers.openai.com/codex/cli/)

| Modelo | Nível | Pra que serve | Conferido |
|---|---|---|---|
| **GPT-6 Luna** (`gpt-6-luna`) | `junior` | Nível GPT-6 rápido e econômico para triagem, edições repetitivas e scripts simples. | 📄 docs (2026-12-03) |
| **GPT-6.1 Terra** (`gpt-6.1-terra`) | `mid` | Equilíbrio entre velocidade e capacidade para features do dia a dia e tarefas visuais. | 📄 docs (2026-12-03) |
| **GPT-6.2 Sol** (`gpt-6.2-sol`) | `senior` | Modelo forte de programação agêntica para features complexas em vários arquivos e refactors. | 📄 docs (2026-12-03) |
| **GPT-6.2 Astra** (`gpt-6.2-astra`) | `principal` | Topo de linha da OpenAI para raciocínio profundo, arquitetura e bugs mais difíceis. | 📄 docs (2026-12-03) |

### Grok Build CLI — xAI

[Manual da ferramenta](skills/po-ai-team/providers/grok.md) · [Documentação oficial](https://docs.x.ai/docs/cli)

| Modelo | Nível | Pra que serve | Conferido |
|---|---|---|---|
| **Grok Build 0.1** (`grok-build-0.1`) | `mid` | Modelo dedicado para código agêntico, ajustado para edições em vários arquivos e depuração. | 📄 docs (2026-12-03) |
| **Grok 4.6** (`grok-4.6`) | `senior` | Raciocínio longo e boa aderência a instruções para tarefas pesadas de software. | 📄 docs (2026-12-03) |
| **Grok 4.7** (`grok-4.7`) | `principal` | Modelo principal da xAI para problemas críticos, raciocínio complexo e autocorreção. | 📄 docs (2026-12-03) |

### GitHub Copilot CLI — GitHub

[Manual da ferramenta](skills/po-ai-team/providers/copilot.md) · [Documentação oficial](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-copilot-cli)

| Modelo | Nível | Pra que serve | Conferido |
|---|---|---|---|
| **GPT-6 Luna (Copilot)** (`gpt-6-luna`) | `junior` | Modelo leve no Copilot para edições rápidas, boilerplate e volume barato. | 📄 docs (2026-12-03) |
| **GPT-6 Sol (Copilot)** (`gpt-6-sol`) | `mid` | Modelo equilibrado no Copilot para implementação de features do dia a dia e refactors. | 📄 docs (2026-12-03) |
| **Claude Sonnet 5.5 (Copilot)** (`claude-sonnet-5-5`) | `senior` | Claude Sonnet na cota do Copilot para depuração difícil e mudanças estruturadas. | 📄 docs (2026-12-03) |
| **GPT-6 Astra (Copilot)** (`gpt-6-astra`) | `principal` | Nível máximo no Copilot para arquitetura e bugs difíceis; consome mais cota premium. | 📄 docs (2026-12-03) |

### Claude Code — Anthropic

[Manual da ferramenta](skills/po-ai-team/providers/claude.md) · [Documentação oficial](https://docs.anthropic.com/en/docs/claude-code/cli-reference)

| Modelo | Nível | Pra que serve | Conferido |
|---|---|---|---|
| **Claude Haiku 5.5** (`claude-haiku-5-5`) | `junior` | Claude mais rápido e econômico para tarefas curtas, resumos e edições simples. | 📄 docs (2026-12-03) |
| **Claude Sonnet 5.5** (`claude-sonnet-5-5`) | `senior` | Equilíbrio entre velocidade e precisão para código diário e rodar o PO com cota apertada. | 📄 docs (2026-12-03) |
| **Claude Opus 5.5** (`claude-opus-5-5`) | `principal` | Modelo forte de código agêntico para projetos complexos quando o senior falha; poupe a cota. | 📄 docs (2026-12-03) |
| **Claude Fable 5.2** (`claude-fable-5-2`) | `principal` | Modelo máximo da Anthropic para pesquisa profunda e arquitetura crítica; maior gasto de cota. | 📄 docs (2026-12-03) |

### Qwen Code — Alibaba / Qwen

[Manual da ferramenta](skills/po-ai-team/providers/qwen.md) · [Documentação oficial](https://github.com/QwenLM/qwen-code)

| Modelo | Nível | Pra que serve | Conferido |
|---|---|---|---|
| **Qwen 3.5 Plus** (`qwen3.5-plus`) | `junior` | Modelo Qwen rápido para edições pequenas, exploração e scripts de rotina. | 📄 docs (2026-12-03) |
| **Qwen3 Coder Plus** (`qwen3-coder-plus`) | `mid` | Modelo Qwen focado em código para navegação de repositório e features padrão. | 📄 docs (2026-12-03) |
| **Qwen3 Coder Next** (`qwen3-coder-next`) | `senior` | Modelo Qwen de código de próxima geração para refactors grandes e bugs difíceis. | 📄 docs (2026-12-03) |
| **Qwen 3.7 Plus** (`qwen3.7-plus`) | `principal` | Modelo de raciocínio principal da Qwen para fluxos agênticos longos e problemas difíceis. | 📄 docs (2026-12-03) |

### Cursor CLI — Cursor

[Manual da ferramenta](skills/po-ai-team/providers/cursor.md) · [Documentação oficial](https://docs.cursor.com/cli/overview)

| Modelo | Nível | Pra que serve | Conferido |
|---|---|---|---|
| **Cursor Auto** (`auto`) | `junior` | Roteador automático do Cursor para tarefas de rotina economizando requisições premium. | 📄 docs (2026-12-03) |
| **Cursor Composer** (`composer-1`) | `mid` | Modelo próprio rápido do Cursor para edições em vários arquivos e iterações de features. | 📄 docs (2026-12-03) |
| **Claude Sonnet 5.5 (Cursor)** (`claude-sonnet-5-5`) | `senior` | Modelo forte de terceiros nos planos do Cursor para refactors difíceis e depuração. | 📄 docs (2026-12-03) |
| **Claude Opus 5.5 (Cursor)** (`claude-opus-5-5`) | `principal` | Modelo de fronteira no Cursor para arquitetura crítica e escalonamentos difíceis. | 📄 docs (2026-12-03) |

### OpenCode — OpenCode

[Manual da ferramenta](skills/po-ai-team/providers/opencode.md) · [Documentação oficial](https://opencode.ai/docs/cli/)

| Modelo | Nível | Pra que serve | Conferido |
|---|---|---|---|
| **Big Pickle (OpenCode Zen)** (`opencode/big-pickle`) | `junior` | Modelo gratuito do OpenCode Zen para edições leves, exploração e tarefas simples. | 📄 docs (2026-12-03) |
| **GPT-6.1 Terra (OpenCode)** (`openai/gpt-6.1-terra`) | `mid` | Modelo intermediário equilibrado via OpenCode para entregas regulares de features. | 📄 docs (2026-12-03) |
| **Claude Sonnet 5.5 (OpenCode)** (`anthropic/claude-sonnet-5-5`) | `senior` | Modelo senior confiável roteado via OpenCode para mudanças complexas. | 📄 docs (2026-12-03) |
| **Claude Opus 5.5 (OpenCode)** (`anthropic/claude-opus-5-5`) | `principal` | Modelo de fronteira via OpenCode para arquitetura crítica e bugs difíceis. | 📄 docs (2026-12-03) |
<!-- models:end -->

---

## Modo autônomo e segurança

CLIs de código em modo headless costumam ter uma flag "autônoma" (como `--dangerously-skip-permissions`, `--always-approve`, `--approval-mode yolo` ou `--dangerously-bypass-approvals-and-sandbox`). Ligar isso permite que o dev em background edite arquivos e rode comandos no terminal **sem parar para pedir confirmação**.

Isso viabiliza tarefas em segundo plano, mas traz um risco real: um prompt mal entendido ou um comando com bug pode sobrescrever arquivos ou executar algo indesejado no seu workspace.

Como o `po-ai-team` mantém você no controle:

- **Consentimento explícito por ferramenta:** O setup explica o risco e pede autorização separadamente para cada ferramenta, gravando `autonomous_consent` em `~/.po-ai-team/team.json`.
- **Modo seguro ou bloqueio:** Se você recusar para uma ferramenta que tem modo headless seguro (`agy`, `claude`, `codex`, `copilot`, `qwen`, `opencode`), o `dispatch.mjs` roda no modo seguro. Se a ferramenta não tiver modo seguro (`grok`, `cursor`), o `dispatch.mjs` sai com código `7` e recusa rodar, sem burlar sua escolha.
- **Briefs fechados e git só local:** Todo brief lista os arquivos permitidos e as zonas proibidas, e o PO **nunca dá push nem merge** sem sua aprovação explícita.
- **Sem chaves de API nem proxy:** O `po-ai-team` não guarda chaves nem roteia tráfego por servidor nenhum — ele só chama as CLIs que você já instalou e logou.

---

## Contribuindo

Quer adicionar outra CLI de código ou atualizar entradas de modelos? Veja [CONTRIBUTING.md](CONTRIBUTING.md).

---

Feito por Lucas Britto (@lucasbrittop) · Licenciado sob a [Licença MIT](LICENSE).
