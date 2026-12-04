# po-ai-team Setup

Build or update the user's team file (`~/.po-ai-team/team.json`, or `$PO_AI_TEAM_HOME/team.json` when `PO_AI_TEAM_HOME` is set). Re-running setup refreshes the existing file without touching any repository files.

- Always reply in the user's language.
- `<skill-dir>` is the folder containing this `setup.md` and `SKILL.md`.
- Never run `probe.mjs` or `dispatch.mjs` with autonomous flags during setup.

## Step 1 — Discover Installed Tools

### Automatic path (default)
Run:
```text
node <skill-dir>/scripts/detect.mjs --json
```
This checks `PATH` and OS-specific `known_paths` from `<skill-dir>/data/tools.json` (for example, `%LOCALAPPDATA%\agy\bin\agy.exe` on Windows), reads versions, and lists models when the CLI supports it. Output is a JSON array:
`[{ "tool": "<id>", "path": "<exe>", "version": "<ver|null>", "models": ["..."] | null }]`.

### Manual path
If the user lists their tools manually (e.g., "I have Antigravity, Codex, and Grok"), or a tool was not found automatically:
1. Check `<skill-dir>/data/tools.json` and `<skill-dir>/providers/<tool>.md` for known install paths.
2. Ask the user for the executable path of any tool `detect.mjs` missed.
3. Pass that path to `probe.mjs` using `--path <exe>`.

## Step 2 — Probe Candidate Models

**A model listed by a CLI is not proof of access; only a probe answer counts.** CLIs can list models that the user's plan cannot actually run.

1. Read `<skill-dir>/data/models.json`. For each detected tool, select active model families (`status !== "removed"`). If `detect.mjs` returned model IDs not yet in `models.json`, include them as candidates too.
2. To save quota, probe **one model per family** using its `default_variant` (do not probe every `-low`/`-medium`/`-high` variant):
   ```text
   node <skill-dir>/scripts/probe.mjs --tool <id> --model <default_variant> [--path <exe>] [--timeout 120]
   ```
   `probe.mjs` sends `"Reply with only the word OK. Do not read, create or edit any file."` using `headless.base` plus `headless.safe` (never autonomous flags).
3. Record each JSON result `{ tool, model, status, reason, checked }`:
   - `available` → keep as `"available"`.
   - `unavailable` → keep in `team.json` as `"unavailable"` with `reason` and `checked` so the PO never recommends or dispatches it.
   - `quota` → keep in `team.json` as `"quota"` with `reason` and `checked` (add `quota_until` if known).
   - `error` → if `reason === "needs_login"`, tell the user how to log in (from `<skill-dir>/providers/<tool>.md`) and offer to re-probe. If `reason === "timeout"` or another error, record the note and continue to the next tool — never abort setup over one broken CLI.

## Step 3 — Ask Only What Cannot Be Detected

Ask the user concisely (in one short turn when possible) only for:

1. **Plan per tool** (optional short label like `Pro`, `Max`, `Free`, `API`, stored in `tools.<id>.plan`).
2. **Autonomous mode consent per tool** (`tools.<id>.autonomous_consent`):
   - Explain clearly that autonomous mode lets the dev CLI edit files and run commands without asking for confirmation.
   - If the user declines for a tool:
     - Check `headless.safe` in `<skill-dir>/data/tools.json`.
     - If `safe` is not `null`, keep `autonomous_consent: false`; `dispatch.mjs` will run the tool in safe mode.
     - If `safe` is `null` (such as `grok` or `cursor`), explain that headless jobs cannot run without autonomous consent (`dispatch.mjs` exits `7`) and exclude that tool's models from active dev duty (or mark them `unavailable` with reason `"no autonomous consent"`).
3. **PO identity and shared PO quota:**
   - Confirm which tool (and model, if known) is acting as the PO right now.
   - Mark `po_quota: true` on models that draw from the **same account/quota** as the PO chat (for example, `claude:*` models when Claude Code is the PO; models in another tool's separate quota, like `agy:claude-sonnet-5-5`, have `po_quota: false`).
   - Ask whether the PO's own model may be dispatched as a last-resort dev during unattended runs (`allow_po_model_autonomous: true` or `false`).
4. **Junior PO check:** If the chosen PO model is in the `junior` tier, warn the user that a `junior` PO tends to verify poorly and suggest at least a `mid` model as PO. Respect their final choice.

## Step 4 — Confirm and Save `team.json`

1. Cross-reference probed models with `<skill-dir>/data/models.json` for `tier` (`junior`, `mid`, `senior`, `principal`) and one-line summaries. Order `models` in preference order within each tier (cheaper/non-PO-quota models first).
2. Present the proposed org chart grouped by tier (`junior`, `mid`, `senior`, `principal`), including unavailable/quota models and their reasons, and ask the user to confirm or adjust tiers, variants, or preference order.
3. After confirmation, write the JSON to a temporary draft file (e.g., `team-draft.json`) using this exact schema, then validate and save it with `team.mjs save --from` instead of hand-writing `team.json`:
   ```json
   {
     "version": 1,
     "updated": "2026-12-03T00:00:00.000Z",
     "po": {
       "tool": "claude",
       "model": "claude-sonnet-5-5"
     },
     "allow_po_model_autonomous": false,
     "tools": {
       "agy": {
         "path": "<resolved-path>",
         "version": "<version-or-null>",
         "plan": "<plan-or-null>",
         "autonomous_consent": true
       }
     },
     "models": [
       {
         "tool": "agy",
         "id": "gemini-4-neon",
         "variant": "gemini-4-neon-high",
         "tier": "mid",
         "status": "available",
         "reason": null,
         "checked": "2026-12-03",
         "quota_until": null,
         "po_quota": false
       }
     ]
   }
   ```
   ```text
   node <skill-dir>/scripts/team.mjs save --from <draft.json>
   ```
   If the draft is invalid, `team.mjs save` prints the schema problems to stderr and exits `5` without modifying the existing `team.json`. Delete the temporary draft file once saved.
4. Ask the user if any probed-OK model is not in their plan or should not be used; mark it with:
   ```text
   node <skill-dir>/scripts/team.mjs mark <tool:id> unavailable --reason "not in my plan"
   ```
   Why: a probe only proves the CLI answered; plans change (real case: a model was listed and answered a CLI probe before the user's IDE showed it unlocked).
5. Verify the saved file by running:
   ```text
   node <skill-dir>/scripts/team.mjs show
   ```
   Show the output to the user and remind them they can update via `team.mjs mark` / `team.mjs save --from` or re-run setup anytime to update their team.
