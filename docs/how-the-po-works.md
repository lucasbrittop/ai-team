# How the PO Works

**English** · [Português (pt-BR)](how-the-po-works.pt-BR.md) · [← Back to README](../README.md)

Most people with more than one AI coding subscription use them one at a time: burn through their strongest model until quota hits zero, then switch to the next tool. When the genuinely hard bug shows up, the best model has no quota left.

`po-ai-team` flips that around. It runs the AI CLIs you already subscribe to like a small software company: one **Product Owner (PO)** agent plans, briefs, verifies, and commits, while tiered developer models write the code in headless background jobs. All your quotas work together instead of waiting for one another to run dry.

---

## 1. What a PO agent actually does

The **PO** is the chat session where you say `"be the PO"` (or `"você é o PO"`). Any agent that reads `SKILL.md` can be the PO — Claude Code and Antigravity are tested in v1, and the same skill folder works across other agents too.

The PO owns:
- **Requirements:** turning your request into concrete, exact specs before any code is written.
- **Briefs:** giving each dev job everything it needs so it does not guess or ask mid-run questions.
- **Verification:** running real tests, builds, and smoke checks — never trusting a dev's "all green" summary on faith.
- **Local commits & handoff logs:** committing verified work locally (never pushing or merging without you) and recording a concise log so any session can resume cleanly.

### The hard rule: the PO never writes code

In the PO chat, the PO **never writes application code**. There are only two strict boundaries around this:

1. **One narrow touch-up exception:** During verification, the PO may fix a tiny non-logic issue directly **only** if it is **≤ ~10 lines, in a single file, with zero new logic** (no new `if`, loop, function, or test — just restoring an approved value, fixing a typo, or tweaking one config/style line). Every touch-up is recorded in the handoff log (`PO fixed: ...`). Anything larger — or any hesitation about whether it counts as logic — goes back to a dev (`junior` is enough).
2. **When the PO's own model must code:** Even as a last resort, the PO's model never codes inside the PO conversation. It is dispatched as a separate headless job (`dispatch.mjs`), and only its report comes back to the PO chat.

---

## 2. The little company & the 4 tiers

Being the PO is a **role**, not a tier. Every coding model you have access to — including models from the PO's own tool — sits on a four-tier ladder in `~/.po-ai-team/team.json`:

| Tier | Company metaphor | What it handles |
|---|---|---|
| `junior` | The intern doing volume | Bulk reading, repetitive edits, prototypes, small well-scoped jobs, and testing whether your project docs are actually clear enough. |
| `mid` | The day-to-day dev | Default workhorse for most features. |
| `senior` | The senior dev (when it gets hard) | Complex multi-file refactors, tricky bugs, security work, or taking over after `mid` fails twice on the same task. |
| `principal` | The "pet dragon" / 60-year tech lead | Scarce frontier tier — called only when things get serious: after `senior` fails twice or runs out of quota, or upfront on critical architecture/security (the PO warns you first). |

Two common setups work equally well:
- **Strong PO (e.g. Claude Code as PO, Antigravity/Codex as devs):** Models sharing the PO's account are marked `po_quota: true` in `team.json`. `team.mjs next` skips them automatically so your PO chat stays alive, using them only as a last resort (with a warning, or in unattended runs only if `allow_po_model_autonomous: true`).
- **Cheaper PO + "pet dragon" dev (e.g. a `mid` model as PO, a frontier model in `principal` via another CLI):** The dragon is just a normal `principal` team member that wakes up only when needed. *(Setup warns if you pick a `junior` model as PO, since very weak models tend to verify poorly, and suggests at least `mid`.)*

---

## 3. Why this makes your quota go further

- **Parallel quotas:** Your PO conversation uses minimal tokens while cheaper dev CLIs spend their own separate quotas doing the heavy editing and iteration.
- **Lean PO context:** `SKILL.md` is short, the PO only reads `providers/<tool>.md` for tools actually in your `team.json`, and after a job finishes it reads `report.md` and the tail of `log.txt` instead of massive diffs.
- **Cheaper PO model & low-quota mode:** Running the PO on a mid-priced model (like Claude Sonnet instead of Opus/Fable) stretches tight allowances further. If you tell the PO its own quota is nearly gone, it enters **low-quota mode** — delegating heavy verification (running big test suites, inspecting diffs) to a `mid` or `senior` dev and keeping its own quota strictly for deciding and committing.
- **Real concurrency:** Read-only/research jobs can run alongside any other job. Two writing jobs can run at the same time whenever their briefs declare disjoint files; when in doubt, the PO waits.

---

## 4. The feature loop (step by step)

For every feature or refactor, the PO follows seven disciplined steps:

1. **Requirements list (`docs/`):** Write a concise spec with exact values (labels, limits, endpoints, colors, schemas) and `Status: approved` confirmed by you before any code is touched. If you delegate approval, the PO marks `Status: approved by PO under delegation — please review`.
2. **Baseline before change:** Whenever a job says "X must not change" (for example, UI layout or CLI output during a refactor), capture a measurable baseline first — screenshots, computed styles, or command outputs — so verification is a real comparison, not a guess.
3. **Brief (`.po-ai-team/jobs/<job>/brief.md`):** Point to the requirements doc instead of repeating it, and include:
   - Exact facts/data the PO already gathered (so the dev never guesses).
   - **Golden rule:** what must remain identical and how it will be checked.
   - **Forbidden zones:** config folders, dependencies, the port/server the PO uses, and git commit/push/merge.
   - **Editable scope:** exact files/folders the dev may touch (mandatory for parallel writes).
   - **Exact check commands** with: *"Run these and paste the real output into `report.md`."*
   - **Exact-value rule:** *"Keep approved values exact; log any small deviation with a reason."*
   - **Direct output check:** *"When a process finishes, inspect the output files directly."*
   - **Deliverables:** expected files plus `<job>/report.md`.
4. **Pick, dispatch, and watch:**
   ```text
   node <skill-dir>/scripts/team.mjs next --tier mid
   node <skill-dir>/scripts/dispatch.mjs --tool <tool> --model <variant> --brief <brief> --job <job-dir>
   node <skill-dir>/scripts/watch.mjs --job <job-dir> --stall-min 15
   ```
   `watch.mjs` tracks the actual dev PID (plus an optional `--busy-file` marker during long silent builds — never matching a generic runtime like `node`, which would match the PO's own dev server).
5. **Verify for real:** Read `report.md` and the tail of `log.txt`, **stop any PO-owned dev server before running a build**, run tests/build/smoke checks yourself, check every step's exit code separately (**never** pipe build into commit like `build | grep && commit`), compare against any baseline, and verify live routes after a deploy if the project deploys.
6. **Commit locally:** Commit verified changes locally. Never push or merge unless you explicitly ask.
7. **Handoff log (`docs/handoff/<YYYY-MM-DD>-po-log.md`):** Append one entry per job (job ID, model used, any PO touch-ups, commit hash, next steps). This survives context compaction and lets a fresh session pick up in seconds.

---

## 5. Escalation, stalls, and quota fallback

When `watch.mjs` exits, the PO reacts mechanically to its status code:

| Status | Exit | What the PO does |
|---|---|---|
| `FINISHED` | `0` | Inspects `report.md`, log tail, and runs real tests. |
| `QUOTA` | `3` | Runs `team.mjs mark <tool:id> quota --reason "..." [--until <ISO>]`, calls `team.mjs next --tier <same-tier>` (picks **same tier first** on another tool or separate quota pool, stepping up only if none left), and re-dispatches with `--continue`. |
| `BILLING` | `9` | Marks `<tool:id>` `billing` (`team.mjs mark <tool:id> billing --reason "..."`), tells you which tool's account/billing to check (e.g., API/Console credits vs. subscription), picks next via `team.mjs next`, and re-dispatches with `--continue`. |
| `NO_ACCESS` | `4` | Marks `<tool:id>` `unavailable` immediately, picks next via `team.mjs next`, and re-dispatches with `--continue`. |
| `STALLED` | `2` | `watch.mjs` killed the hung process tree. PO checks `git status`, runs tests, and re-dispatches with `--continue`. |
| `ERROR` | `1` | Non-zero exit or login error. Reads the log tail; asks you to log in if auth expired, otherwise inspects the working tree and re-dispatches with `--continue`. |

Three guardrails govern every recovery:
- **Never start over:** Every retry or quota switch passes `--continue`, which appends *"Continue from the current working tree; do not start over."*
- **Two-strike escalation:** After two failures (stalls or failed verifications) on the same task at one tier, the PO steps up one tier instead of repeating the same attempt.
- **Everything exhausted (`team.mjs next` exits `6` / `NONE`):** The PO stops at a safe point, updates the handoff log with what is done and what remains, and tells you when quotas reset (if known). Once a model's `quota_until` timestamp passes, `team.mjs next` treats it as available again automatically.

---

## 6. Start-to-finish example

Suppose you are building a web dashboard for an issue tracker (Node/React) and want to **add Saved Filters with CSV Export and refactor the table header component** without changing its existing layout.

### Step 1 — Approved requirements & baseline
The PO writes `docs/requirements/saved-filters.md` with exact values:
- Up to `10` saved filters per workspace, persisted via `POST /api/filters` and `GET /api/filters`.
- Button label `"Export CSV"`, columns `id,title,status,assignee,updated_at`.
- Header background `#111827`, text `#F9FAFB` (contrast ≥ 12:1).
- Line at the top: `Status: approved` (after you review and confirm).

Because the table header is being refactored with "layout must not change", the PO captures a **baseline** before any dev touches code: screenshots at desktop/mobile widths, computed header height (`56px`) and text colors, plus current `npm test` output.

### Step 2 — Writing the brief (and running a parallel audit)
The PO writes `.po-ai-team/jobs/job-01/brief.md` pointing to `docs/requirements/saved-filters.md`:

```markdown
## Scope (allowed edits)
- src/components/TableHeader.tsx
- src/components/SavedFiltersBar.tsx
- src/routes/api/filters.ts
- src/routes/api/export.ts
- tests/filters.test.ts

## Golden rule
The existing table header layout and desktop/mobile height (56px) must stay
identical to the baseline. The PO will compare computed styles and screenshots.

## Forbidden zones
- Do not edit package.json, lockfiles, or config files.
- Do not bind to port 3000 (used by the PO's preview server).
- Do not run git commit, push, or merge.

## Checks (run and paste real output into report.md)
- npm test
- npm run typecheck
- npm run build
Keep approved values exact; log any deviation with a reason.
When a process finishes, inspect the output files directly.
```

While a `mid` dev starts `job-01`, the PO also launches a small read-only `junior` job (`job-02`) to check whether `docs/ui-conventions.md` matches the components — a cheap job that quickly flags an outdated spacing rule in the docs without touching a single code file.

### Step 3 — Quota hit mid-job → seamless fallback
Twelve minutes into `job-01`, the first `mid` model hits `429 RESOURCE_EXHAUSTED`. `watch.mjs` exits `3` (`QUOTA`).

The PO does not panic and does not reset the working tree:
1. Marks the first model in `team.json` as `quota`.
2. Calls `team.mjs next --tier mid`, which picks another `mid` model on a **second tool** (same tier first!).
3. Runs `dispatch.mjs --continue` with the same brief. The second dev sees the half-finished files already on disk, completes the remaining API route and tests, and writes `.po-ai-team/jobs/job-01/report.md`.

### Step 4 — Verification catches real bugs with green tests
`report.md` reports `npm test` and `npm run typecheck` all green. The PO verifies anyway:
1. Stops its own preview server on port 3000 so nothing clashes with the build.
2. Runs `npm test`, `npm run typecheck`, and `npm run build` **as separate commands** checking each exit code — never `npm run build | grep "Built" && git commit`, which would silently commit a broken build when `grep` returns `0`.
3. Starts the built app and compares against the baseline:
   - **Bug 1 (found by baseline check):** The refactored header uses `#9CA3AF` text instead of the approved `#F9FAFB`, dropping contrast. That is a 1-line color value mismatch with zero logic — the PO applies the tiny touch-up directly and logs `PO fixed: restored approved #F9FAFB header text in src/components/TableHeader.tsx`.
   - **Bug 2 (found by smoke check):** Clicking `"Export CSV"` while signed in redirects to `/login` because the route middleware checks a header that the download link omitted. That requires new logic, so the PO **does not touch it** — it writes a focused follow-up brief (`job-03`) for a `mid` dev, verifies the real downloaded `.csv` file directly, and confirms all tests and builds pass.

### Step 5 — Local commit & handoff log
The PO commits the verified feature locally (never pushing without your OK) and appends one entry to `docs/handoff/2026-12-03-po-log.md` with job IDs, models used (including the quota fallback), the logged 1-line touch-up, and the commit hash.

---

## 7. Tip: Use stacked PRs when shipping a series of features

When your PO team ships faster than a human can review one giant branch, stack small PRs instead:

1. Create `feat/saved-filters-api` from `main` → PO finishes and verifies → open **PR #1** into `main`.
2. Branch `feat/saved-filters-ui` off `feat/saved-filters-api` → PO keeps shipping while PR #1 is in review → open **PR #2** targeting `feat/saved-filters-api`.
3. Once PR #1 merges into `main`, rebase `feat/saved-filters-ui` onto `main` and retarget PR #2 to `main`.

Each PR stays small and easy to review, and your team never sits idle waiting for a merge.
