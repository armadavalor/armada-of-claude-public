# <PROJECT NAME>

One paragraph: what it is, for whom, which stack. Current state: <phase / last milestone>.

## Commands
- dev: `<command>` | typecheck: `<command>` | lint: `<command>` | test: `<command>` (quiet reporter, `| tail -40`)

## Architecture (only what the code does not show; 5 lines max)
- <layer / package> → <responsibility>
- Critical files: `<path>` (engine), `<path>` (auth). Use plan mode before touching them.

## Conventions
- <language/locale rule>, <style rule>, <naming exception>
- User-visible text: <language>, sentence case instead of Title Case (the AI habit of ALL CAPS is banned).
- Visual work: reference = the path in CANONICAL; done = screenshot/render + comparison with the reference.

## Don't
- <project-specific bans>
- Change files outside the scope (reading them is fine), refactor unasked, or pile on tests nobody asked for.
- Edit a committed migration (environments that already applied it diverge); write a new migration.

## Memory and archive (docs/)
- A "Project memory" block arrives at session start (Armada of Claude mod). If it did not, read `docs/HANDOFF.md` first.
- `docs/HANDOFF.md`: where we left off (`/handoff` when the work is done). `docs/DECISIONS.md`: only ACTIVE rows are valid. `docs/CANONICAL.md`: the single valid path of each asset. `docs/LESSONS.md`: wrong assumptions and lessons. `docs/LICENSES.md`: source and license of every asset/package from outside (add a row when you add one).
- `_archive/` and files carrying `<!-- status: archived -->` are not valid: do not read them, copy them or use them as examples. If they show up in a Glob result, ignore them.
- If `graphify-out/` exists, start an open-ended code question (which file, what calls what) with `graphify query "<question>"`; read a known file directly. The commit hook updates the graph from the AST (no LLM); for docs/images use `/graphify --update`.
- When the direction changes: a row in DECISIONS, the old asset to `_archive/YYYY-MM-short-name/` (+WHY.md), CANONICAL updated; one commit. Cleanup, pivot, freeze, restore drill: `/cleanup`. The pre-commit memory gate is in `.githooks/` (bypass only if the user asks: `--no-verify`).

## Who does what
- Work that changes behavior is tried in the running app with `/verify` (`.claude/skills/verify`; fill in the commands on first use).
- `/code-review` before merging; the project's red lines are in `REVIEW.md` (root).
- Model choice, tempo and Codex/agy rules: global CLAUDE.md (Codex only when the user says so, `AGENTS.md`).
