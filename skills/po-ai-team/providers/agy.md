# Antigravity CLI (`agy`)

Vendor: Google · Catalog source: `cli` (verified 2026-12-03) · Docs: https://antigravity.google/docs/cli

## Install & login

Install Antigravity CLI following the official docs at https://antigravity.google/docs/cli, then sign in with `agy login`. Verify with `agy --version`.

## Find it

- **Binaries:** `agy.exe`, `agy` (Windows); `agy` (macOS/Linux).
- **Windows note:** `agy` is **not** added to `PATH` on Windows by default. `detect.mjs` checks `%LOCALAPPDATA%\agy\bin\agy.exe`.
- **macOS / Linux known paths:** `~/.local/bin/agy`, `/usr/local/bin/agy`.

## Run headless

- **Base flags:** `-p "<prompt>" --model <variant> --print-timeout 0`
  - Always include `--print-timeout 0` so long headless jobs do not abort on the default print timeout.
- **Autonomous mode** (requires `autonomous_consent: true`): `--mode accept-edits --dangerously-skip-permissions`
- **Safe mode** (when `autonomous_consent: false`): `--mode accept-edits`
- `dispatch.mjs` constructs these flags automatically from `tools.json`.
- **Resume / delete conversations:** Verified via CLI (`agy --help`, `agy conversations clean --help`). `dispatch.mjs` passes `--output-format json` to capture `conversation_id`, resumes with `--conversation <id>` via `--resume-from`, and `cleanup.mjs` deletes recorded IDs with `agy conversations clean --yes <id>`.

## Models

List candidate models with `agy models` (first column holds the model ID).

**Important:** `agy models` may list models your plan cannot actually run (for example, `gemini-4-carbon-*` and `gemini-pro-orchestrator`). **Always probe** one default variant per family with `probe.mjs` during setup — listing is never proof of access.

Active catalog families (weakest to strongest):
- `gemini-4-hydrogen` (`junior`, default `gemini-4-hydrogen-high`): fast, cheap workhorse for small jobs, bulk reading, and checking doc clarity.
- `gemini-4-neon` (`mid`, default `gemini-4-neon-high`): default workhorse for main features (typically 10–40 min, honest reports).
- `gemini-pro-orchestrator-neon` (`senior`): multi-step Neon orchestrator.
- `claude-sonnet-5-5` (`senior`, default `claude-sonnet-5-5-medium`): strong senior fallback on Antigravity's separate Claude quota.
- `gemini-4-carbon` (`principal`, default `gemini-4-carbon-medium`): top Gemini model, rarely needed; not in every plan.
- `gemini-pro-orchestrator` (`principal`): Carbon orchestrator; not in every plan.
- `claude-opus-5-5` (`principal`, default `claude-opus-5-5-medium`): heavyweight Claude fallback via `agy`.

Removed models (`gemini-4-argon`, `gemini-4-flash`) were replaced by Neon and Hydrogen. `gemini-pro-orchestrator-argon` is deprecated.

## Quota & errors

- **Separate quotas inside `agy`:** Claude and GPT-OSS models routed through Antigravity have a separate quota pool from Gemini models. If `agy:gemini-4-neon` hits quota, `agy:claude-sonnet-5-5` can still run (and does not draw from a separate Claude Code subscription, so `po_quota` is `false` when Claude Code is the PO).
- **Orchestrator quota warning:** Orchestrators run an entire phase in one job and can burn through weekly quota mid-job. Test them on a small phase first before committing a large feature.
- **Detected patterns (`tools.json`):**
  - Quota (`QUOTA`, exit `3`): `429`, `RESOURCE_EXHAUSTED`, `quota exceeded`, `rate limit exceeded`, `usage limit reached`, `too many requests`.
  - Billing (`BILLING`, exit `9`): `credit balance is too low`, `insufficient credit`, `payment required`, `402`.
  - No access (`NO_ACCESS`, exit `4`): `403`, `PERMISSION_DENIED`, `not available for your plan`, `model not found`, `does not have access`, `not allowed`, `upgrade your plan`.
  - Login (`ERROR`, exit `1`): `401`, `UNAUTHENTICATED`, `not logged in`, `please login`, `agy login`, `authentication required`.

## Stalls

`agy` buffers output and writes most of its log near the end of a run. A healthy 20-minute job can leave `log.txt` unchanged until completion.

- Pass `--stall-min 30` to `watch.mjs` for medium/long `agy` jobs instead of the 15-minute default.
- For jobs running long builds or test suites, also use `--busy-file <path>` (have the brief touch/remove the marker around the build) instead of matching a generic process name like `node`.

## When this tool is the PO

**Tested as PO in v1.**

- **Skills folder:** Copy the `skills/po-ai-team/` folder to:
  - Global (all projects): `~/.gemini/config/skills/po-ai-team/`
  - Project-local: `.agents/skills/po-ai-team/`
- Verify current customization paths at https://antigravity.google/docs/cli if needed.
- Trigger setup by asking the agent to "configure my team" (or run `setup.md`), and start PO sessions with "be the PO" or "você é o PO".
- Mark `po_quota: true` on `agy` models that share the same quota pool as your PO session model (remember Gemini vs. Claude/GPT-OSS pools inside `agy` are separate).
