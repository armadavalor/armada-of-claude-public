---
name: agy-worker
description: Hand mechanical work, tests/docs, long-context reading and an independent second opinion to the Antigravity CLI (agy, Google account quota). ONLY when the user says "use agy / antigravity / gemini". Protects the Claude quota.
---

# agy-worker

Antigravity CLI (`agy`) = the successor of Gemini CLI (the old `gemini` Google login was closed on 2026-06-18; the `@google/gemini-cli` login does not work, do not use it). Separate quota (the user's Google account). Claude = orchestrator + reviewer. Called **only when the user explicitly asks** (same rule as Codex); otherwise the workers are Claude agents.

## Setup / status (verified 2026-10-08)
- Binary: `$LOCALAPPDATA/agy/bin/agy.exe` (NOT on PATH; in Bash `AGY="$LOCALAPPDATA/agy/bin/agy.exe"`). Version 1.3.1; you must be signed in with `agy` first.
- List the models: `"$AGY" models` (account/quota can change, rerun when in doubt).
- Headless (`-p`) WORKED on Windows from Bash and with redirected output (8 s, `OK`/file-write test). The known old hang bug was not seen in this version; still ALWAYS use `timeout` + `--print-timeout` + `< /dev/null`.

## Models (agy models, 2026-10-08)
| Slug | When |
|---|---|
| `gemini-3.8-flash-low/medium/high` | **Default worker.** Mechanical transformation, writing tests, docs, formatting. `low` = fast/cheap, `medium` if it is not easy. |
| `gemini-3.7-flash-*`, `gemini-3.6-flash-*` | Old flash; fallback if 3.8 errors. |
| `gemini-3.1-pro-high` / `-low` | Hard reasoning: independent diagnosis, second opinion, wide repo reading/summarizing. The most expensive Gemini. |
| `claude-sonnet-4-6`, `claude-opus-4-6-thinking` | Do not use: calling the same model family from another quota makes no sense, and our main quota already has newer ones. |
| `gpt-oss-120b-medium` | Do not use (quality unclear); only if the user asks. |

Note: Gemini's strengths are very long context + fast flash. Engine/state/auth/money/dictionary/race-condition work is NOT given (CLAUDE.md "never to a cheap model").

## Work that goes to it
- Mechanical: bulk renaming, import ordering, lint cleanup, moving files.
- Writing tests (clear spec, a pattern exists), documentation, README/spec drafts.
- Wide reading: "where is X used in this folder, summarize" (read-only).
- Independent second opinion / review (read-only, below).

## Call patterns
`$REPO` is the repo root, `$TMP` the scratchpad. The prompt is single-topic and stupidly specific: TASK + SCOPE (file paths) + ACCEPTANCE (command) + DO NOT TOUCH. Whether agy reads the repo `CLAUDE.md`/`AGENTS.md` is not verified: write the rules into the prompt.

```bash
AGY="$LOCALAPPDATA/agy/bin/agy.exe"

# 1) Edit work (writes files)
cd "$REPO" && timeout 600 "$AGY" -p "TASK: ... SCOPE: ... ACCEPTANCE: ... DO NOT TOUCH: ..." \
  --mode accept-edits --model gemini-3.8-flash-medium --print-timeout 540s \
  < /dev/null > "$TMP/agy-out.md" 2> "$TMP/agy-err.txt"

# 2) Read-only: second opinion / review / wide exploration (plan mode, writes no files)
cd "$REPO" && timeout 600 "$AGY" -p "Question: ... Do not change code; write the diagnosis and the suggestion." \
  --mode plan --model gemini-3.1-pro-high --print-timeout 540s \
  < /dev/null > "$TMP/agy-opinion.md" 2> "$TMP/agy-err.txt"

# 3) Independent review (agy has no review subcommand): give the diff in the prompt
git -C "$REPO" diff > "$TMP/d.patch"; "$AGY" -p "Review this diff for bugs/regressions: $(cat "$TMP/d.patch")" --mode plan ...
```
- If you need structured output: `--output-format json` or `--json-schema <schema|path>`.
- Extra folder: `--add-dir`. Continue a chat: `-c`. Terminal restriction: `--sandbox`.
- In headless mode, work that needs a shell command did not pass even with a `permissions.allow` rule (`command(...)`) (tried 2026-10-08). Allowed on 2026-10-08: for work that needs commands ADD `--dangerously-skip-permissions` (it works); it is not needed for file editing/reading only. Write the scope + DO NOT TOUCH into the prompt, and check on return with `git diff --stat`.
- If you call from PowerShell, give the prompt in Start-Process with inner quotes (`'"text"'`), otherwise you get an "unexpected argument" error.
- Long work: Bash `run_in_background`.

## Claude's return check (every time, same as codex-worker)
1. Read the output file (short); check that `agy-err.txt` is empty.
2. `git diff --stat`; revert any change that goes outside the scope / into a "do not touch" file.
3. Run the project's typecheck + lint + relevant tests YOURSELF; do not trust agy's claim that it is done.
4. Grep for the project's prohibitions (`toUpperCase` without a locale, emoji, `index.css`, etc.).
5. Accepted → report to the user. Rejected → one correction round, if that fails Claude takes it and says why.

## Limits
- Live servers, deploys, DB migrations, `git push` and secret files are not given to agy.
- Claude and agy do not work on the same file at the same time; parallel = a separate worktree.
- The output is not pasted raw into the main context; summarize.
- On a quota/limit error or a model-not-found error, rerun `agy models` and change by one step.

## Agent Board (user tracking)
On every handoff: `node ~/.claude/agent-board/board.mjs add "<title>" --agent agy --model <m> --project <p>` (returns an id); when done `set <id> --status review|done|failed --note "..."`. View: `~/.claude/agent-board/board.html`.
