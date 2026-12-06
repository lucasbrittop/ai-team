# po-ai-team Setup

**This is a one-time, per-machine setup. `~/.po-ai-team/team.json` is shared by every project, chat and agent. Re-run only to refresh.**

Build or refresh the user's global team file (`~/.po-ai-team/team.json`, or `$PO_AI_TEAM_HOME/team.json` when `PO_AI_TEAM_HOME` is set) without touching any repository files.

- Always reply in the user's language.
- `<skill-dir>` is the folder containing this `setup.md` and `SKILL.md`.
- Never run `setup.mjs`, `probe.mjs`, or `dispatch.mjs` with autonomous flags during setup.

## Step 1 — Run One-Command Detection, Probing & Draft

Run `setup.mjs`, passing the tool ID of the agent acting as the PO (`--po-tool <id>`, e.g., `claude`, `agy`, `codex`):

```text
node <skill-dir>/scripts/setup.mjs --po-tool <id> [--concurrency 4] [--timeout 180] [--only <tool,...>]
```

What `setup.mjs` does in one step:
- Detects installed CLIs in `PATH` and OS-specific `known_paths` from `<skill-dir>/data/tools.json`.
- Probes, in parallel (4 at a time by default), the `default_variant` of every **active** model family in `<skill-dir>/data/models.json` using safe mode (`Reply with only the word OK. Do not read, create or edit any file.`). Skips `deprecated` and `removed` models entirely.
- Normalizes every executable path to forward slashes, sets `po.tool`, marks `po_quota: true` on models belonging to the PO tool, sets `cleanup: "ask"`, sets `autonomous_consent: false` and `plan: null` on every tool, and orders models by tier then rank.
- Writes a valid draft `Team` file to `~/.po-ai-team/team.draft.json` (or `$PO_AI_TEAM_HOME/team.draft.json`, or `--out <file>`) and prints a summary table plus the draft path.

### Manual fallback (only if a tool was missed)
If the user has an installed CLI that `setup.mjs` did not detect, check `<skill-dir>/providers/<tool>.md` for known paths, ask the user for the executable path, probe its active `default_variant` entries with `node <skill-dir>/scripts/probe.mjs --tool <id> --model <variant> --path <exe>`, and add the tool and probed results to the draft.

## Step 2 — Show the Table & Explain Any Non-Available Results

Show the summary table printed by `setup.mjs` (`tier`, `tool:id`, `status`, `reason`) to the user.

Explain any non-`available` results clearly:
- **`billing`:** The CLI failed with a billing/credit error (such as `"Credit balance is too low"` or HTTP `402`), **not** plan quota. In headless mode, some CLIs (for example `claude -p`) can bill a separate API/Console account instead of the user's interactive subscription. Point the user to `<skill-dir>/providers/<tool>.md` (e.g., `providers/claude.md`) to check which account headless uses and how to switch back to their subscription or top up credits.
- **`quota`:** The model hit its current rate/usage limit. It stays in the team file as `quota` (not skipped permanently).
- **`unavailable`:** The plan does not have access to this model; it stays recorded as `unavailable` so the PO never dispatches it.
- **`error`:** If `reason === "needs_login"`, tell the user how to sign in (from `<skill-dir>/providers/<tool>.md`) and offer to re-run `setup.mjs --only <tool>`. If `reason === "timeout"` or another error, note it and continue — never abort setup over one broken CLI.

## Step 3 — Ask Only What Cannot Be Detected

In one short turn, ask the user **only** for:

1. **Plan per detected tool** (optional short label like `Pro`, `Max`, `Free`, `API`, stored in `tools.<id>.plan`).
2. **Autonomous mode consent per tool** (`tools.<id>.autonomous_consent`):
   - Explain plainly that autonomous mode lets the dev CLI edit files and run commands without asking for confirmation.
   - If declined and `headless.safe` in `<skill-dir>/data/tools.json` is not `null`, keep `autonomous_consent: false` (`dispatch.mjs` will use safe mode).
   - If declined and `headless.safe` is `null` (such as `grok` or `cursor`), explain that headless jobs cannot run without autonomous consent (`dispatch.mjs` exits `7`) and mark that tool's models `unavailable` with reason `"no autonomous consent"`.
3. **`allow_po_model_autonomous`** (whether the PO's own model may be dispatched as a last-resort dev during unattended runs: `true` or `false`). Also confirm which PO model is in use — if it is in the `junior` tier, warn that a `junior` PO tends to verify poorly and suggest at least a `mid` model.
4. **Any answered model not in your plan or not wanted?**
   - Why: a CLI probe only proves the CLI answered; plans and IDE unlocks change. Mark any unwanted or out-of-plan model as `status: "unavailable"` with a short reason (e.g., `"not in my plan"`).
5. **Conversation cleanup preference (`cleanup`):**
   - Ask whether to clean up finished dev conversations `"auto"`, `"ask"` (default), or `"never"` after a feature is verified and committed.
   - Explain clearly that cleanup **only** deletes conversation IDs recorded by `po-ai-team` jobs (and never touches the user's own conversations).

## Step 4 — Edit Draft, Save & Verify

1. Edit the draft JSON file written by `setup.mjs` (never hand-write `team.json` from scratch) to apply the user's answers (`plan`, `autonomous_consent`, `allow_po_model_autonomous`, `cleanup`, optional `po.model`, any `unavailable` marks, or preference reordering).
2. Validate and save using `team.mjs save --from`:
   ```text
   node <skill-dir>/scripts/team.mjs save --from <draft-path>
   ```
   `team.mjs save` validates the schema, normalizes every `tools.*.path` to forward slashes, and verifies every tool executable exists on disk — if anything fails, it prints the errors to stderr and exits `5` without modifying any existing `team.json`. Delete the draft file after saving.
3. Verify and display the saved team:
   ```text
   node <skill-dir>/scripts/team.mjs show
   ```
   Show the output to the user and remind them:

**This is a one-time, per-machine setup. `~/.po-ai-team/team.json` is shared by every project, chat and agent. Re-run only to refresh.**
