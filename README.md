# po-ai-team

**English** · [Português (pt-BR)](README.pt-BR.md) · **[Read the guide: How the PO Works →](docs/how-the-po-works.md)**

Turn the AI coding CLIs you already subscribe to into a small software company: one Product Owner (PO) agent plans, writes briefs, verifies real outputs, and commits locally — and **never writes code**. Cheaper models do the coding by tier, while your strongest models stay fresh for hard escalations. When one tool hits quota, the PO switches to another model at the same tier and continues right from the current working tree.

Works as a **Claude Code plugin** and as a portable **`SKILL.md`** for any agent that supports skills. Zero npm dependencies; runs on Windows, macOS, and Linux (Node.js ≥ 18).

---

## Who this is for

`po-ai-team` is built for developers with **tight quota** — whether you pay for a basic plan out of pocket or you are near the end of the month trying to **make your quota go further**.

- Instead of burning your strongest AI to zero on routine edits and then hopping to the next tool, **all your quotas work together** at the same time.
- Works great even if you only have **one** coding CLI besides your main one (for example, Claude Code + Antigravity). Having more tools is a bonus.
- If you have plenty of quota and never feel limits, you probably do not need this.

---

## How the little company works

The **PO** is a **role**, not a tier — any agent can be the PO. The PO knows your requirements and codebase, writes briefs, checks real test/build outputs, and makes local commits, but **never codes** (the sole exception is a logged verification touch-up of ≤ ~10 lines in a single file with zero new logic; even when the PO's own model has to code as a last resort, it runs in a separate headless session).

Every coding model you have access to sits on a four-tier ladder:

| Tier | Company role | When the PO picks it |
|---|---|---|
| `junior` | Intern doing volume | Bulk reading, repetitive edits, prototypes, small jobs, and testing whether your docs are clear enough. |
| `mid` | Day-to-day developer | Default workhorse for regular features. |
| `senior` | Senior dev (when it gets hard) | Complex multi-file refactors, tough bugs, security, or after `mid` fails twice on the same task. |
| `principal` | The "pet dragon" / 60-year tech lead | Scarce top tier — called only when things get serious (after `senior` fails twice or runs out of quota, or upfront on critical architecture/security with a warning to you first). |

> **Quota tip:** Run the PO session on a cheaper model (for example, Claude Sonnet instead of Opus or Fable) when quota is tight. When your PO allowance is nearly gone, tell the PO — it switches to **low-quota mode**, delegating heavy verification to a `mid` or `senior` dev and saving its own quota strictly for deciding and committing.

**Conversations:** Fix-ups go back to the same dev conversation (`--resume-from`) instead of re-reading the repository, and finished conversations created by `po-ai-team` can be cleaned up automatically after each feature (or on prompt via `cleanup.mjs`).

Want the full walkthrough, real-world lessons, and an end-to-end example? Read **[How the PO Works](docs/how-the-po-works.md)**.

---

## Installation

### Claude Code (recommended — tested as PO)

```text
/plugin marketplace add lucasbrittop/po-ai-team
/plugin install po-ai-team@po-ai-team
```

Then run `/po-ai-team:setup` to detect your tools and build your team.

*(Manual skill install for Claude Code: copy `skills/po-ai-team/` to `~/.claude/skills/po-ai-team/` for global use or `.claude/skills/po-ai-team/` for one project.)*

### Other agents (portable `SKILL.md`)

Copy the `skills/po-ai-team/` folder from this repository into your agent's skills directory. The skill is self-contained (scripts, catalog, and provider manuals live inside `skills/po-ai-team/`).

| Agent | PO status | Copy `skills/po-ai-team/` to | Docs |
|---|---|---|---|
| **Antigravity CLI (`agy`)** | **Tested as PO** | Global: `~/.gemini/config/skills/po-ai-team/`<br>Project: `.agents/skills/po-ai-team/` | [Antigravity CLI docs](https://antigravity.google/docs/cli) |
| **OpenAI Codex CLI (`codex`)** | Not tested as PO yet | Global: `~/.codex/skills/po-ai-team/` or `~/.agents/skills/po-ai-team/`<br>Project: `.agents/skills/po-ai-team/` | [Codex CLI docs](https://developers.openai.com/codex/cli/) |
| **Grok Build CLI (`grok`)** | Not tested as PO yet | Global: `~/.grok/skills/po-ai-team/` or `~/.agents/skills/po-ai-team/`<br>Project: `.grok/skills/po-ai-team/` or `.agents/skills/po-ai-team/` | [Grok CLI docs](https://docs.x.ai/docs/cli) |
| **GitHub Copilot CLI (`copilot`)** | Not tested as PO yet | Global: `~/.copilot/skills/po-ai-team/` or `~/.agents/skills/po-ai-team/`<br>Project: `.github/skills/po-ai-team/` or `.agents/skills/po-ai-team/` | [Copilot CLI docs](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-copilot-cli) |
| **Qwen Code (`qwen`)** | Not tested as PO yet | Project: `.qwen/skills/po-ai-team/` (for global paths and discovery rules, check docs) | [Qwen Code docs](https://github.com/QwenLM/qwen-code) |
| **Cursor CLI (`cursor`)** | Not tested as PO yet | Global: `~/.cursor/skills/po-ai-team/` or `~/.agents/skills/po-ai-team/`<br>Project: `.cursor/skills/po-ai-team/` or `.agents/skills/po-ai-team/` | [Cursor CLI docs](https://docs.cursor.com/cli/overview) |
| **OpenCode (`opencode`)** | Not tested as PO yet | Global: `~/.config/opencode/skills/po-ai-team/` or `~/.agents/skills/po-ai-team/`<br>Project: `.opencode/skills/po-ai-team/` or `.agents/skills/po-ai-team/` | [OpenCode docs](https://opencode.ai/docs/cli/) |

**Tested as PO in v1:** Claude Code and Antigravity. Other agents are **not tested as PO yet**, though all 8 tools have headless dev manuals and CLI catalog entries.

---

## First use

**Setup is one-time per machine.** Your team file (`~/.po-ai-team/team.json`) is shared by every project, chat, and agent — you never need to repeat setup per repository (re-run only when you want to refresh).

1. **Run setup:**
   - In Claude Code: `/po-ai-team:setup`
   - In any other agent: say `"configure my team"` (or `"configura meu time"`).
2. **What setup does:**
   - Runs `setup.mjs` to detect installed CLIs in `PATH` and OS-specific install locations (for example, `%LOCALAPPDATA%\agy\bin\agy.exe` on Windows, where `agy` is not added to `PATH`) and probes active model families in parallel in safe mode (`Reply with only the word OK`).
   - Asks only what cannot be detected: your plan labels, per-tool autonomous-mode consent, whether the PO model may run autonomously, and whether any answered model is not in your plan.
   - Saves your org chart to `~/.po-ai-team/team.json` (shared across every project and agent; editable by hand; re-run setup anytime to refresh).
3. **Start a PO session:**
   - Say `"be the PO"`, `"você é o PO"`, or `"use the team"` and describe the feature you want built.
   - The PO writes a requirements doc for your approval, creates a brief in `.po-ai-team/jobs/<job>/brief.md`, dispatches a dev model, watches for stalls or quota limits, verifies real outputs, commits locally, and logs the handoff.

---

## Supported tools & model catalog

> **Heads up:** Model names change monthly. Setup **always probes** your installed CLIs before adding a model to your team — a model listed here (or even printed by a tool's own `models` command) is **not** proof that your plan has access to it.

Tables below are ordered from weakest to strongest (`junior` → `principal`) per tool and generated directly from `skills/po-ai-team/data/models.json`.

<!-- models:start -->
*Updated 2026-12-03 — ✅ CLI = verified by running the CLI · 📄 docs = from official documentation.*

### Antigravity CLI — Google

[Provider manual](skills/po-ai-team/providers/agy.md) · [Official docs](https://antigravity.google/docs/cli)

| Model | Tier | What it's good at | Checked |
|---|---|---|---|
| **Gemini 4 Hydrogen** (`gemini-4-hydrogen`) | `junior` | Fast, cheap workhorse for small jobs, bulk reading, and verifying if docs are clear enough. | ✅ CLI (2026-12-03) |
| **Gemini 4 Neon** (`gemini-4-neon`) | `mid` | Best balance and default for features; did all main jobs in 10–40 min with honest reports. | ✅ CLI (2026-12-03) |
| **Gemini Pro Orchestrator Neon** (`gemini-pro-orchestrator-neon`) | `senior` | Multi-step Neon orchestrator that runs a whole phase and can hit weekly quota mid-job. | ✅ CLI (2026-12-03) |
| **Claude Sonnet 5.5 (via agy)** (`claude-sonnet-5-5`) | `senior` | Strong senior fallback on Antigravity's separate Claude quota when mid models stall or run out. | ✅ CLI (2026-12-03) |
| **Gemini 4 Carbon** (`gemini-4-carbon`) | `principal` | Top Gemini model, rarely needed; not in every plan — setup checks access. | ✅ CLI (2026-12-03) |
| **Gemini Pro Orchestrator (Carbon)** (`gemini-pro-orchestrator`) | `principal` | Carbon orchestrator that runs a whole phase and can hit weekly quota mid-job; not in every plan. | ✅ CLI (2026-12-03) |
| **Claude Opus 5.5 (via agy)** (`claude-opus-5-5`) | `principal` | Heavyweight Claude model via agy for hard bugs and architecture when senior fails. | ✅ CLI (2026-12-03) |
| **Gemini Pro Orchestrator Argon** (`gemini-pro-orchestrator-argon`) *(deprecated)* | `mid` | Deprecated Argon orchestrator that runs a whole phase and can hit weekly quota mid-job. | ✅ CLI (2026-12-03) |

### OpenAI Codex CLI — OpenAI

[Provider manual](skills/po-ai-team/providers/codex.md) · [Official docs](https://developers.openai.com/codex/cli/)

| Model | Tier | What it's good at | Checked |
|---|---|---|---|
| **GPT-6 Luna** (`gpt-6-luna`) | `junior` | Fast, economical GPT-6 tier for triage, repetitive edits, and simple scripts. | 📄 docs (2026-12-03) |
| **GPT-6.1 Terra** (`gpt-6.1-terra`) | `mid` | Balanced speed and capability for everyday features and UI/computer-use tasks. | 📄 docs (2026-12-03) |
| **GPT-6.2 Sol** (`gpt-6.2-sol`) | `senior` | Strong daily coding agent model for complex multi-file features and refactors. | 📄 docs (2026-12-03) |
| **GPT-6.2 Astra** (`gpt-6.2-astra`) | `principal` | OpenAI flagship for deep multi-step reasoning, architecture, and the hardest bugs. | 📄 docs (2026-12-03) |

### Grok Build CLI — xAI

[Provider manual](skills/po-ai-team/providers/grok.md) · [Official docs](https://docs.x.ai/docs/cli)

| Model | Tier | What it's good at | Checked |
|---|---|---|---|
| **Grok Build 0.1** (`grok-build-0.1`) | `mid` | Dedicated agentic coding model tuned for multi-file terminal edits and debugging. | 📄 docs (2026-12-03) |
| **Grok 4.6** (`grok-4.6`) | `senior` | Strong long-horizon reasoning and instruction following for tough software tasks. | 📄 docs (2026-12-03) |
| **Grok 4.7** (`grok-4.7`) | `principal` | xAI flagship coding and reasoning model for critical problems and self-correction. | 📄 docs (2026-12-03) |

### GitHub Copilot CLI — GitHub

[Provider manual](skills/po-ai-team/providers/copilot.md) · [Official docs](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-copilot-cli)

| Model | Tier | What it's good at | Checked |
|---|---|---|---|
| **GPT-6 Luna (Copilot)** (`gpt-6-luna`) | `junior` | Lightweight Copilot model for quick edits, boilerplate, and low-cost bulk tasks. | 📄 docs (2026-12-03) |
| **GPT-6 Sol (Copilot)** (`gpt-6-sol`) | `mid` | Balanced Copilot workhorse for everyday feature implementation and refactors. | 📄 docs (2026-12-03) |
| **Claude Sonnet 5.5 (Copilot)** (`claude-sonnet-5-5`) | `senior` | Anthropic Sonnet via Copilot quota for tougher debugging and structured changes. | 📄 docs (2026-12-03) |
| **GPT-6 Astra (Copilot)** (`gpt-6-astra`) | `principal` | Top Copilot tier for architecture decisions and hard bugs; uses more premium quota. | 📄 docs (2026-12-03) |

### Claude Code — Anthropic

[Provider manual](skills/po-ai-team/providers/claude.md) · [Official docs](https://docs.anthropic.com/en/docs/claude-code/cli-reference)

| Model | Tier | What it's good at | Checked |
|---|---|---|---|
| **Claude Haiku 5.5** (`claude-haiku-5-5`) | `junior` | Fastest, lowest-quota Claude for quick subagent tasks, summaries, and simple edits. | 📄 docs (2026-12-03) |
| **Claude Sonnet 5.5** (`claude-sonnet-5-5`) | `senior` | Balanced speed and accuracy for daily engineering and running the PO on tight quota. | 📄 docs (2026-12-03) |
| **Claude Opus 5.5** (`claude-opus-5-5`) | `principal` | Deep agentic coding model for complex projects when senior models fail; save its quota. | 📄 docs (2026-12-03) |
| **Claude Fable 5.2** (`claude-fable-5-2`) | `principal` | Anthropic's top model for deep research and hardest architecture; heaviest quota use. | 📄 docs (2026-12-03) |

### Qwen Code — Alibaba / Qwen

[Provider manual](skills/po-ai-team/providers/qwen.md) · [Official docs](https://github.com/QwenLM/qwen-code)

| Model | Tier | What it's good at | Checked |
|---|---|---|---|
| **Qwen 3.5 Plus** (`qwen3.5-plus`) | `junior` | Fast general Qwen model for small edits, exploration, and routine scripting. | 📄 docs (2026-12-03) |
| **Qwen3 Coder Plus** (`qwen3-coder-plus`) | `mid` | Code-specialized Qwen model for repository navigation and standard feature work. | 📄 docs (2026-12-03) |
| **Qwen3 Coder Next** (`qwen3-coder-next`) | `senior` | Next-generation Qwen coding model for multi-file refactors and harder bugs. | 📄 docs (2026-12-03) |
| **Qwen 3.7 Plus** (`qwen3.7-plus`) | `principal` | Flagship Qwen reasoning model for multi-step agentic workflows and hard problems. | 📄 docs (2026-12-03) |

### Cursor CLI — Cursor

[Provider manual](skills/po-ai-team/providers/cursor.md) · [Official docs](https://docs.cursor.com/cli/overview)

| Model | Tier | What it's good at | Checked |
|---|---|---|---|
| **Cursor Auto** (`auto`) | `junior` | Cursor's automatic router for routine tasks while conserving premium fast requests. | 📄 docs (2026-12-03) |
| **Cursor Composer** (`composer-1`) | `mid` | Cursor's fast first-party coding model for multi-file edits and feature iterations. | 📄 docs (2026-12-03) |
| **Claude Sonnet 5.5 (Cursor)** (`claude-sonnet-5-5`) | `senior` | Strong third-party coding model on Cursor plans for tricky refactors and debugging. | 📄 docs (2026-12-03) |
| **Claude Opus 5.5 (Cursor)** (`claude-opus-5-5`) | `principal` | Top frontier model inside Cursor for critical architecture and hard escalations. | 📄 docs (2026-12-03) |

### OpenCode — OpenCode

[Provider manual](skills/po-ai-team/providers/opencode.md) · [Official docs](https://opencode.ai/docs/cli/)

| Model | Tier | What it's good at | Checked |
|---|---|---|---|
| **Big Pickle (OpenCode Zen)** (`opencode/big-pickle`) | `junior` | Free-tier Zen coding model for lightweight edits, exploration, and low-stakes tasks. | 📄 docs (2026-12-03) |
| **GPT-6.1 Terra (OpenCode)** (`openai/gpt-6.1-terra`) | `mid` | Balanced mid-tier provider model via OpenCode for regular feature delivery. | 📄 docs (2026-12-03) |
| **Claude Sonnet 5.5 (OpenCode)** (`anthropic/claude-sonnet-5-5`) | `senior` | Reliable senior coding model routed through OpenCode for complex changes. | 📄 docs (2026-12-03) |
| **Claude Opus 5.5 (OpenCode)** (`anthropic/claude-opus-5-5`) | `principal` | Frontier escalation model via OpenCode for high-stakes architecture and bugs. | 📄 docs (2026-12-03) |
<!-- models:end -->

---

## Autonomous mode & safety

Headless coding CLIs often have an "autonomous" flag (such as `--dangerously-skip-permissions`, `--always-approve`, `--approval-mode yolo`, or `--dangerously-bypass-approvals-and-sandbox`). Turning that on lets a background dev edit files and run shell commands **without pausing to ask your permission**.

That makes unattended jobs possible, but it carries real risk: a misunderstood prompt or a buggy command can overwrite files or run unintended scripts in your workspace.

How `po-ai-team` keeps you in control:

- **Explicit consent per tool:** Setup explains the risk and asks for consent separately for each tool, storing `autonomous_consent` in `~/.po-ai-team/team.json`.
- **Safe fallback or hard stop:** If you say no for a tool that offers a safe headless mode (`agy`, `claude`, `codex`, `copilot`, `qwen`, `opencode`), `dispatch.mjs` uses safe mode instead. If a tool has no safe headless mode (`grok`, `cursor`), `dispatch.mjs` exits `7` and refuses to run it rather than bypassing your choice.
- **Scoped briefs and local-only git:** Every brief declares allowed files and forbidden zones, and the PO **never pushes or merges** without your explicit approval.
- **No API keys or proxy:** `po-ai-team` never collects keys or routes traffic through a third-party server — it only runs CLIs you already installed and signed into.

---

## Contributing

Want to add another AI coding CLI or refresh model entries? See [CONTRIBUTING.md](CONTRIBUTING.md).

---

Made by Lucas Britto (@lucasbrittop) · Licensed under the [MIT License](LICENSE).
