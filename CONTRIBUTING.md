# Contributing to po-ai-team

Contributions are welcome — especially new AI coding CLI providers, refreshed model catalogs, and cross-platform fixes.

## Core rules

- **Zero npm dependencies:** Only built-in Node.js modules (`node:fs`, `node:child_process`, `node:test`, etc.) on Node ≥ 18.
- **Cross-platform:** Everything must work on Windows, macOS, and Linux.
- **Agent-neutral skill docs:** Files under `skills/po-ai-team/` must not require Claude-Code-only tools (`run_in_background`, `TaskCreate`, `Monitor tool`).
- **Privacy:** Never commit personal paths, local machine details, API keys, or personal contact addresses.
- **Generated README tables:** Never hand-edit the model tables between `<!-- models:start -->` and `<!-- models:end -->` in `README.md` or `README.pt-BR.md`. Always regenerate them with `npm run readme`.

---

## Adding a new AI coding CLI

A tool only needs a headless/non-interactive mode to work as a dev worker in `po-ai-team`. To add a new tool `<id>` (lowercase slug, e.g. `mycli`):

### 1. Add the tool entry to `skills/po-ai-team/data/tools.json`

Verify flags and paths against the tool's **official documentation** (`source: "docs"`) or directly by running the installed CLI (`source: "cli"`). Include every required field:

- `id`, `name`, `vendor`, `docs_url`
- `binaries`: `{ "win": [...], "posix": [...] }`
- `known_paths`: `{ "win": [...], "mac": [...], "linux": [...] }` (use environment variables like `%LOCALAPPDATA%`, `%APPDATA%`, `%USERPROFILE%`, or `~` — never hardcoded user paths)
- `version_args`: e.g. `["--version"]`
- `list_models_args`: argument array or `null` if the CLI cannot list models
- `list_models_parse`: `"first_column"`, `"lines"`, or `null`
- `headless`:
  - `base`: string array containing both `"{model}"` and `"{prompt}"` placeholders
  - `autonomous`: flags used only when `autonomous_consent: true`
  - `safe`: flags for safer headless execution when consent is declined, or `null` if none exists
- `quota_patterns`, `no_access_patterns`, `login_patterns`, `billing_patterns`: case-insensitive substring lists (avoid bare words like `"quota"` or `"billing"` that can appear in normal dev summaries)
- `session` (optional): conversation reuse and cleanup metadata:
  - `resume_args`: string array containing `"{session}"` (e.g. `["--resume", "{session}"]`, or a full subcommand containing `"{prompt}"` like Codex `["exec", "resume", "--model", "{model}", "{session}", "{prompt}"]`), or `null` if resuming is not supported
  - `id_source`: `"json_output"`, `"list_command"`, or `null`
  - `json_args` (optional): flags to enable JSON output when `id_source` is `"json_output"` (e.g. `["--output-format", "json"]`), or `null`
  - `list_args`: CLI args to list conversations, or `null`
  - `delete_args`: string array containing `"{session}"` to delete a single recorded conversation (e.g. `["conversations", "clean", "--yes", "{session}"]`), or `null` if deletion is manual
  - `source`: `"cli"` or `"docs"`
- `source`: `"cli"` or `"docs"`
- `checked`: `"YYYY-MM-DD"`

Note: `tests/catalog.test.mjs` asserts the exact list of tool IDs in `tools.json`; update that test when adding a new tool.

### 2. Add model entries to `skills/po-ai-team/data/models.json`

Add one entry per model family for `<id>`:

- `tool`: must match `id` in `tools.json`
- `id`, `name`
- `tier`: one of `"junior"`, `"mid"`, `"senior"`, `"principal"`
- `rank`: unique positive integer per tool, ordered weakest (`1`) to strongest
- `variants`: non-empty array of model variant IDs; `default_variant` must be in `variants`
- `summary_en`, `summary_pt`: crisp one-line summaries in English and Brazilian Portuguese
- `status`: `"active"`, `"deprecated"`, or `"removed"` (and `status_date`: `"YYYY-MM-DD"` or `null`)
- `source`: `"cli"` or `"docs"`
- `checked`: `"YYYY-MM-DD"`

When a model is discontinued, mark `"status": "removed"` with `status_date` instead of deleting the entry — `render-readme.mjs` omits removed models automatically.

### 3. Add the provider manual `skills/po-ai-team/providers/<id>.md`

Every tool in `tools.json` must have a matching provider manual with **these exact 7 `##` headings** (enforced by `tests/docs.test.mjs`):

1. `## Install & login`
2. `## Find it`
3. `## Run headless`
4. `## Models`
5. `## Quota & errors`
6. `## Stalls`
7. `## When this tool is the PO` (document the agent's skills directory from official docs, link the docs URL, and note whether it has been tested as PO)

### 4. Regenerate the READMEs

```text
npm run readme
```

This updates the model tables in both `README.md` and `README.pt-BR.md` from `skills/po-ai-team/data/models.json`.

### 5. Run all checks before opening a PR

```text
npm test
npm run readme -- --check
npm run check
```

If you have Claude Code installed, also run:

```text
claude plugin validate .
```

All checks must pass before your PR is ready for review.
