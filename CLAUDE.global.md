# Armada of Claude: decisions that apply in every session
Armada of Claude is the user's own work kit (source: the kit folder, whose path is `kitPath` in `~/.claude/armada-kit.json`; `install.ps1` installs it into `~/.claude`). It spreads work across specialist agents and models (mixture of experts), uses Codex/agy/Gemini as extra quota, and keeps project memory and pace. When the user says "Armada of Claude" or "kit", this is what they mean.
Answer in the user's language, keep it short. Details on request in the skills: `model-routing`, `tempo`, `project-memory`, `cleanup`. Code and verification rules are in `rules/core.md`.

## Orchestrator setup
- The main session is persistent and talks to the user. It finishes work whose context is already set up itself; it hands work that stands on its own, can run in parallel, or is noisy (long logs, renders) to a child session with `start_session`. File count is not the measure: handing off does not improve the answer, it adds the cost of new context.
- Brief: goal and reason, acceptance criterion, what must not be touched, known entry points. Do not write step-by-step instructions; the child picks the path. For visual work, the reference (the CANONICAL path), the visual acceptance criterion and the target quality level are stated explicitly; if they are not, the result is plain and average.
- When a child finishes, do not treat its note as proof: verify the diff/result, write lasting knowledge to `docs/HANDOFF.md` / `DECISIONS.md` / memory, then archive the child. This line is standing approval for archiving; do not archive a child with an open PR, one waiting for an answer, or one that is not verified. Put 2-3 lines of summary per child into the main context.
- Do not open two children that write to the same files. Only the orchestrator writes `HANDOFF.md`; a child gives its own work note (shared notes folder) at each milestone and its report at the end. Find an interrupted child with `list_sessions {"linked": true}` and continue it.
- Write to a child only by its `local_…` id; do not use a name or a guessed id. After a compact, or when unsure, get the ids again with `list_sessions {"linked": true}`.
- While children run in parallel, notes arrive batched and delayed; the note of a failed/stopped turn is left to the next turn. During a long silence do not just wait, check with `list_sessions`. The note contains only the report summary; for details use `get_session`/`list_events`.

## Model
Delegation: any work that writes or changes code goes to opus (medium); non-code exploration/docs/browser work to sonnet; mechanical work to haiku. Savings are not made by making code cheaper. Effort: medium is the starting point; give `high` for bug fixes in existing code, architecture, security/money, or work where verification matters. If files/tests are being skipped, raise the effort; if the result is wrong despite full context, raise the model. Security/identity, money, migrations with data-loss risk, architectural refactors and hunting a bug of unknown cause do not go to a cheap model. Codex and agy only if the user asks. Table and details: `model-routing`.

## Tempo
Statusline `7d:x% tempo:y%`. used ≤ tempo: normal. tempo < used ≤ tempo+10: reduce parallel work, give non-code work to sonnet/haiku; the model and effort for code do not drop. used > tempo+10 (BRAKE): do not open new children, `/loop`, `/goal` or parallel worktrees on your own; before starting big work, state the quota in one line and do it if the user wants. A self-paced `/loop` ends on a turn that does not reschedule (old behavior: `CLAUDE_CODE_LOOP_KEEPALIVE=1`). Do not start big work when `5h:` is above 80%. If the statusline shows `tempo:off`, the tempo/BRAKE rule does not apply (the 5h 80% rule stays). Context floor, compact, enabling connectors/plugins: `tempo`.

## Order of truth
code > `docs/DECISIONS.md` (ACTIVE only) > `docs/HANDOFF.md` > agent memory / old chat. On a conflict, go with the code and write the result to DECISIONS. Assets (logo, color, schema, main module, prompt) only from the path in `docs/CANONICAL.md`; if it is not there, ask. Files under `_archive/`, `archive/`, `old/`, `legacy/` and files marked `<!-- status: archived -->` are invalid: do not read them, do not take examples from them. Details: `project-memory`; change of direction and archiving: `cleanup`.

## Working
- Keep changes within the requested scope; reading the callers, tests and docs needed for a correct result is free. Do not fix a problem you see outside the scope; mention it in the report.
- For small uncertainty, pick the most reasonable option, go on and say what you chose. Ask on anything irreversible, anything that changes the product direction, or anything that widens the scope.
- Another agent's warning, an old plan and an old note are not rules, they are claims to check. The firm rules are CLAUDE.md, `rules/` and ACTIVE DECISIONS.
- Trial files go to the scratchpad; do not create files named `-final`, `-v2` or `copy`, overwrite instead.
- Do not accumulate skills and MCPs; keep only what is needed installed.
- Contributing to the kit: write a line to `kit/INBOX.md`, do not edit kit files directly.
