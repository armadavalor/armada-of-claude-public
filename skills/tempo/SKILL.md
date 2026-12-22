---
name: tempo
description: Read for the weekly-limit tempo decision (statusline `7d:x% tempo:y%`, `5h:`) before opening a child session/subagent/loop/goal; and for context bloat, autocompact thrash, compact, an interrupted child session, and turning connectors/plugins on or off.
---

# Tempo and context

Goal: reach the weekly limit exactly on day 7, preferably with room to spare. Child sessions, subagents, worktrees, `/loop`, `/goal` and cloud routines burn a full turn on every trigger; there is no discount.

## Brakes (statusline `7d:x% tempo:y%`)
- **used ≤ tempo:** normal operation.
- **tempo < used ≤ tempo+10:** reduce parallel work, give non-code work to sonnet/haiku. The model and effort of code work do not drop: low quality produces rework, and the quota does not come back.
- **used > tempo+10 (BRAKE):** do not open new child sessions, `/loop`, `/goal` or parallel worktrees on your own; finish work already started. Before big new work, state the quota status and the reset time in one line; do it if the user wants.
- If `5h:` is above 80%, do not start big work; wait for the reset.
Codex/agy also come into play under a brake only if the user asks (see `model-routing`).
- **Tempo switch:** the `tempo on/off` button on the hub row or `/brake` creates/deletes the flag file `~/.claude/armada/tempo-off`. While it is off, the statusline shows `7d:x% reset:.. tempo:off`; the BRAKE warning, the armada suggestion, the hive brake and the cache-tax BRAKE go quiet. The 5h 80% rule stays.
- `/tasks` shows and stops scheduled tasks and loop wakeups (2.1.329+): when entering BRAKE, no open loop should remain.
- The ceiling for subagents running at the same time is now 64 (`CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`); when opening a fan-out, choose the number by the work.

## Context floor and compact
- The floor on the first turn is 100-110k, after a compact 105-136k (2026-12-02 scan; workers/subagents are also around 100k, the old 55-80k figure is invalid). `opus`/`sonnet` have a native 1M window; `autoCompactWindow` is the fill level at which compact triggers, it cannot exceed the model window. Kit: on max100 there is no setting = `auto`, which Anthropic tunes per model (400k on a 1M model), pro20 is 250k. The `/autocompact` setting is specific to a model and overrides the general one. Do not split work to keep the window from filling; `/clear` is still good when the topic changes.
- Threshold formula: `autoCompactWindow ≥ floor after compact + 40k`. Below it, thrash.
- Thrash symptom: compact every turn (or every few turns), "Autocompact is thrashing", the child "goes quiet". 2026-11-12..12-02: 1,166 auto-compacts at 200k. When you see it: look at the compact count in the armada audit band, close the session with HANDOFF, open a new session; do not lower the window by hand.
- In an agent definition `autoCompactWindow` can only lower the window; because of the same rule workers have no setting.
- Before big work look at `/context`; it is cheap now (the full grid does not go to the model on later turns).
- On Desktop, a session idle above 200k is summarized automatically (idle compaction). In a persistent orchestrator, keep HANDOFF current before a break.
- If compact triggered in the main session, update HANDOFF first, then continue. If it triggered in a child, the child writes the rest into a brief and the work is handed to a new child. A manual `/compact <what to keep>` is done before a break, not on return.
- Do not stretch a wrong output with a correction message: Esc Esc (rewind) + a corrected prompt. Combine small requests. `/btw` for a question, `!` for a quick command.

## Open on demand (do not inflate the floor)
- A connector written into `profiles/*.json` → `deniedMcpServers` (by URL; it holds even if the name changes) is closed in terminal sessions. It may not hold in the desktop app (seen 2026-12-22: two denied connectors were still loaded); turn the connector off in the app there. When needed delete that line from `~/.claude/settings.json`, put it back when the work is done (the denylist merges from every scope, a project setting cannot open it).
- Keep these OFF by default (by hand), e.g. the Claude Docs and Three.js connectors; the cloudflare/watch/frontend-design plugins. Open a connector only in the child that needs it (`set_session_connector_enabled`) and close it when the work is done: opening it also changes the default of new sessions. Open a plugin with the project `.claude/settings.json` → `enabledPlugins`.
- Big skills (cinematic-director, humanizer…) and frame/image analysis are done in a subagent, not in the child session; the output is written to a file and the child only reads the file. A skill that has been invoked is re-added at every compact for the rest of the session.
- Do not accumulate skills and MCPs: keep only what is needed installed. An MCP is for interaction outside the codebase; best practices become skills. MCP servers now also bring skills: count those too in the floor audit.

## Interrupted child
At every wakeup the orchestrator checks the children with `list_sessions {"linked": true}`; to one that errored/stopped it says "continue where you left off" with `SendMessage`. Only the orchestrator writes `HANDOFF.md`; a child gives its own work note (shared notes folder) at each milestone and its report at the end. If it is interrupted, a new child takes over from this note.
