---
name: cleanup
description: 'Project hygiene and archiving. Finds old/scattered files, mixed-up designs and decisions without a status; after the user chooses, moves them one by one under _archive/ and records it. Triggers: "/cleanup", "clean up the project", "old files got mixed up", "archive", "direction changed", "pivot", "it turned into spaghetti".'
---

# /cleanup

Goal: only what is **currently valid** stays in the active workspace; the old is not deleted, it sits under `_archive/` with its reason.
Zero-token scan first, model thinking after. Nothing is moved until the user chooses.

## 1. Scan (burns no tokens)
```
pwsh ~/.claude/project-memory/project-memory.ps1 check <repo>
```
If there is no `docs/` memory, ask first: `pwsh ~/.claude/project-memory/project-memory.ps1 init <repo> -Direction "<one-sentence direction>"` (does not touch existing files).

## 2. Suggest (one table, without reading files)
One row for every WARN in the report: `# | what | suggestion | risk`. Suggestion types:
- **archive**: `git mv <path> _archive/YYYY-MM-short-name/` + `WHY.md` (2-4 lines: what, why it was dropped, what replaced it, date).
- **label**: add `<!-- status: active -->` or `<!-- status: archived -->` to the doc (move it if archived).
- **canonicalize**: if there are copies of the same asset (logo, color, schema, prompt), write the valid one to `docs/CANONICAL.md` and archive the others.
- **fix a decision**: ACTIVE/SUPERSEDED on a decision row without a status; mark the conflicting one SUPERSEDED, put the new no. in the `Replaces` column.
- **gitignore**: tool leftovers (`.playwright-mcp/`, `_scratch/` …): no move, just ignore.
- **large binary**: `git tag archive/YYYY-MM-name` + delete (way back: `git checkout <tag> -- <path>`). This always needs a separate approval.
- **exception**: a path that looks like archive/copy by name but is used live (backup script, a published `-final` asset): instead of moving/renaming, add `- \`path\` | reason` to the CANONICAL `## Exceptions` list. Only for an old/published asset; give a new file a proper name.
Mark anything unclear (I do not know whether it is active or archive) as a "question"; do not move on a guess.

## 3. The user chooses
AskUserQuestion or "these numbers": anything not chosen is untouched. Do not suggest deleting; archive = moving.

## 4. Apply (each item = one commit, if the user asked for commits)
1. `git mv` (a normal move if outside git) → `WHY.md`.
2. Update or remove references in code; **leave no reference** to an `_archive/` path.
3. A line in `docs/DECISIONS.md`: `| D-NNN | date | ACTIVE | <what was archived, why> | <invalidated no> | /cleanup |`.
4. Update `docs/CANONICAL.md` (the new valid path).
5. Message: `chore: archive <short-name> (<reason>)`.

## 5. Verify
Run `project-memory.ps1 check` again → did the warning count drop; run typecheck/tests if there are any (they break if a reference to the archive is left). Report the result in one line: `before N warnings → now M`.
The pre-commit gate (`.githooks/pre-commit` → `check -Gate`) stops, at commit, a code reference to `_archive/`, files with copy/temp names, and decision rows without a Status. If the gate stopped you, do not suggest `--no-verify`; fix the cause.

## Direction change (pivot) protocol
When the user says "we are doing X now":
1. A new ACTIVE row in DECISIONS; mark the old direction SUPERSEDED.
2. Suggest the folders/docs of the old direction **in bulk** (a single `_archive/YYYY-MM-old-direction/`).
3. **Before** archiving, suggest `git tag pivot/YYYY-MM-name` (separate approval). The tag is a full snapshot of the old direction: it comes back with `git checkout pivot/... -- <path>`.
4. If it is a JS/TS project, after the move run `npx knip --no-progress | tail -40`: the list of dead exports/files/dependencies left over from the old direction. Suggest them one by one, no bulk deleting.
5. Rewrite the "Direction" section of HANDOFF (`/handoff`).

## Freeze protocol
If a project or subsystem will be put on hold ("we are leaving it for now"):
1. `/handoff`: "Now" + "Unfinished" complete; the first command on return should be item 1 of "Next step".
2. In DECISIONS: `| D-NNN | date | ACTIVE | <name> frozen: <reason>, resume condition <what must happen> | - | /cleanup |`.
3. At the top of the frozen doc put `<!-- status: active -->` (not `<!-- status: archived -->`) + `> Frozen YYYY-MM-DD: <reason>` on the first line. Freeze ≠ archive; it is valid but waiting.
4. If something has a deadline (payment, certificate, form date), write it to the CANONICAL `## Expiring` list; `check` warns 30 days before.
To unfreeze: mark the freeze row SUPERSEDED in DECISIONS, new row "resumed".

## Restore drill (every 3 months; its date is in CANONICAL `## Expiring`)
Prove that the archive works, otherwise the archive is only a trash can:
1. Pick an asset under `_archive/` (ask the user); restore it temporarily with `git mv`, or with `git checkout pivot/<tag> -- <path>`.
2. Check whether the code/tests still build and whether WHY.md is still understandable (reading WHY.md is allowed; archived content is not).
3. Undo it (`git restore --staged --worktree <path>` or `git mv` back); no commit.
4. Move the drill date in CANONICAL forward 3 months; write the result to LESSONS in one line (if a problem came up).

## Don't
- Do not read inside `_archive/`, copy from there, or take the design there as an example (unless the user explicitly asks for that file).
- Do not archive or edit historical records such as old migrations, published API contracts, `CHANGELOG`; they are already history. A schema change = a new migration.
- Do not canonicalize an asset whose license/source is unclear; first add a line to `docs/LICENSES.md`.
- No deleting without approval, no tag without approval, no commit without approval. Do not open `.env*` files.
