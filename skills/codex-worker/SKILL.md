---
name: codex-worker
description: Hand mechanical work, tests, docs and independent review to the Codex CLI on ChatGPT Pro. Protects the Claude quota. Applies in every project; project limits are in AGENTS.md at the repo root.
---

# codex-worker

Codex = cheap worker, separate quota (ChatGPT Pro). Claude = orchestrator, reviewer. Codex reads `AGENTS.md` at the repo root automatically. If there is no AGENTS.md, first create it from the kit template (`templates/AGENTS.md` in the kit clone; the clone's path is `kitPath` in `~/.claude/armada-kit.json`) and fill in the "Do not touch" list for the project.

## Work that goes to Codex
- Mechanical: fixed renaming, import ordering, cleaning lint/typecheck errors, moving files.
- Writing tests: clear spec, an existing pattern.
- i18n / string moves (without changing meaning).
- Documentation, README, spec drafts.
- Second opinion: independent diagnosis of a bug; an alternative to Claude's solution.
- Independent review: `codex exec review --uncommitted`.

## Work that stays with Claude
The AGENTS.md "Do not touch" list + the general rule: core engine/state, auth, money/points, schema and migrations, multi-file architectural changes, hunting "I don't know why it broke".

## Call pattern
Each task is a short, single-topic spec. Output goes to a file, and only a summary of that file goes into the main context. `$REPO` = repo root, `$TMP` = scratchpad.

```bash
# 1) Normal work, in the working tree (Claude does not touch the same files at the same time)
codex exec -s workspace-write -C "$REPO" -o "$TMP/codex-out.md" \
  "TASK: <one sentence>. SCOPE: <file/folder>. ACCEPTANCE: <test/command>. Follow the AGENTS.md rules."

# 2) Risky/experimental work, isolated worktree (while Claude works in parallel)
codex exec --worktree -s workspace-write -C "$REPO" -o "$TMP/codex-out.md" "<spec>"

# 3) Independent review
codex exec review --uncommitted -C "$REPO" -o "$TMP/codex-review.md"

# 4) Second opinion, without touching files
codex exec -s read-only -C "$REPO" -o "$TMP/codex-opinion.md" \
  "Question: <bug/decision>. Do not change code, write your diagnosis and suggestion."
```

Model rule: **default = the latest version of the Sol series** (~/.codex/config.toml, no `-m` needed), **strongest = the latest version of the Astra series** (`-m <astra>`). Read the current name from `~/.codex/models_cache.json`; on 2026-12-22 it is `gpt-6.2-sol` and `gpt-6.3-astra`. Effort `-c model_reasoning_effort="medium"`. If a model is rejected as "not in accessible catalog", the CLI is old: `npm i -g @openai/codex@latest`. Use `"high"` for hard diagnosis. It can take long: Bash `timeout` 600000, `run_in_background` if needed.

## Claude's return check (every time)
1. Read `$TMP/codex-out.md` (short).
2. `git diff --stat`; if a file from the AGENTS.md "Do not touch" list is in it, revert the diff and do the work yourself.
3. Run the project's typecheck/lint/test command yourself; do not trust Codex's "passed" claim.
4. Grep for the project's prohibitions (the AGENTS.md "Required" section).
5. Accepted: report to the user. Rejected: one correction round, if it is still bad take it back to Claude and say why.

## Limits
- Live servers, deploys, applying DB migrations and git push are not given to Codex.
- Claude and Codex do not work on the same file at the same time; parallel work = `--worktree`.
- Codex output is not pasted raw into the main context; summarize.

## Joining forces on big work
If the Astra series is open in the plan (`<astra>` = the latest version, rule above), on big/architectural work the orchestrator and Astra work together:
1. The orchestrator writes the spec.
2. A read-only second plan from Astra: `codex exec -s read-only -m <astra> -c model_reasoning_effort="high" -o "$TMP/astra-plan.md" "Spec: ... Write your own plan, the risks and the differences. Do not change code."`
3. The orchestrator compares the two plans and presents the synthesis to the user; implementation follows the model table (code Opus, the mechanical part Codex).
4. At the end, independent review: `codex exec review --uncommitted -m <astra>`.
Astra is expensive; use it for big work, not errands.

## Link to tempo
If the user has enabled Codex and the statusline `7d` used > tempo, shift the share of mechanical work to Codex.

## Agent Board (user tracking)
On every handoff: `node ~/.claude/agent-board/board.mjs add "<title>" --agent codex --model <m> --project <p>` (returns an id); when done `set <id> --status review|done|failed --note "..."`. View: `~/.claude/agent-board/board.html`.
