# Armada of Claude

*[Turkish](README.tr.md)*

A portable Claude Code setup kit. One installer turns a plain `~/.claude` into a working environment:
settings and plan profiles, a global `CLAUDE.md` with rules, a weekly-quota "tempo" status line,
worker subagents routed by model, project memory and archive hygiene, and a set of mods (dashboard,
cache warning, lesson capture, subagent panel, multi-model council and more).

Nothing in the kit is tied to one person's machine. Project paths, the projects the dashboard watches,
the plan profile and optional integrations all come from **your** setup, entered at install time or later.

> Everything here is in English: rules, skills, commands and panel text. Claude still answers in the language you write in.

## Requirements
- Claude Code **2.1.354** or newer (`install.ps1 -Check` warns on older versions).
- Windows: Windows PowerShell 5.1 or PowerShell 7. macOS/Linux: PowerShell 7 (`brew install powershell`).
- `git`. Optional: `node` (≥ 24.22.1 for the `rea` CLI), `uv` (research CLIs), `python` (video tool), Codex CLI.

## Install
Pick the profile that matches your plan. Always look first with `-DryRun`.
```powershell
pwsh ./install.ps1 -Profile max100 -DryRun   # Claude Max ($100/$200): show what would change
pwsh ./install.ps1 -Profile max100
pwsh ./install.ps1 -Profile pro20            # Claude Pro ($20)
```
- `-KeepClaudeMd` keeps your existing global `CLAUDE.md`.
- Every run backs up what it replaces under `~/.claude/archive/kit-backup-<date>/`; `-Rollback` restores it.
- The kit records where it lives in `~/.claude/armada-kit.json` (`kitPath`), so you can clone it anywhere.
- `CLAUDE_CONFIG_DIR` is honoured if you keep your config somewhere other than `~/.claude`.

Restart Claude Code afterwards. After the first reply the status line shows `7d:x% tempo:y%`.

## Make it yours
| What | Where you set it |
|---|---|
| Projects shown on the dashboard | `claude plugin configure armada@inline` → `projects` = `Name=Path,Name=Path` (e.g. `MyApp=C:/dev/myapp`), or the **+** button in the panel |
| Plan / model / effort / auto-compact | `-Profile max100` or `pro20` (`profiles/*.json`) |
| Optional mods | `-Mods hive,armada-theme` to add, `-Remove <mod>` to drop |
| Council members | `mods/llm-council/council.config.json` (Claude-only by default; add Codex or local Ollama members) |
| Codex session path | `CODEX_HOME` or `~/.codex` |
| Your own tool notes | `~/.claude/tools/<tool>.md` (outside the kit, see `skills/tool-routes`) |

Per project, once, in a session opened in that repo: `/init-memory <one-line project direction>` sets up project memory
(`docs/HANDOFF.md`, `DECISIONS.md`, `CANONICAL.md`, `LESSONS.md`, `_archive/`, a pre-commit gate).

## What's inside
| Path | Purpose |
|---|---|
| `CLAUDE.global.md` → `~/.claude/CLAUDE.md` | Orchestrator rules, model routing, tempo, source-of-truth order |
| `rules/core.md` | Code, security, verification, git and token discipline for every agent |
| `statusline-pace.ps1` | `7d:used% tempo:elapsed%` + `5h:` + `ctx:`; red `BRAKE` when usage runs >10 points ahead of time |
| `agents/worker-{haiku,sonnet,opus}.md` | Subagents that enforce the model table |
| `profiles/*.json` | settings.json overlays per plan |
| `skills/` | model selection, tempo, project memory, cleanup, research router, Codex/agy workers, reverse engineering, video, learning from videos, council, grilling, anti-slop |
| `project-memory/project-memory.ps1` | `init` (set up project memory) and `check` (zero-token health check) |
| `templates/` | project `CLAUDE.md`, `AGENTS.md`, memory skeleton |
| `mods/` | Claude Code mods, loaded through `CLAUDE_CODE_PLUGIN_DIRS` |
| `tracking/` | optional daily "what's new" tracker for Claude releases (scheduled task, proposes only) |
| `INBOX.md` | inbox: sessions in other projects add a line here instead of editing the kit directly |
| `REVIEW.md` | dated facts that go stale; `-Check` flags rows older than 30 days |

## A second Claude account (optional)
You can connect one more account through the CLI: keep the desktop app on your main account and sign the terminal in to the
other one (`claude auth login`). Any plan works; two seats in the same
organization count as one account.
- The hub then shows that account's quota card by itself. With one account there is no card.
- To hand work to it, copy `templates/optional/second-account` to `~/.claude/skills/second-account`, start a new session and say
  "use the second account". Until you copy it, it does nothing.

## Mods
Always installed: `armada` (dashboard, `/hub`, `/handoff`, `/check`, `/init-memory`, command guide on `k`), `cache-tax`
(warns before sending into a cold prompt cache), `reflect` (offers to save a correction as a lesson in
`docs/LESSONS.md`), `savvy` (subagent panel), `hardware` (live hardware panel, Windows), `ponytail-fold`,
`llm-council` (`/council <topic>`: several models discuss, one chair summarises).

Optional: `hive` (quota-aware 24/7 work loop; per-project rules in `.claude/hive.json`), `armada-theme` (theme).
Off by default: `blast-radius` (stops destructive commands and lists what would be lost).

Check a mod: `claude plugin validate mods/<mod>`; unit tests: `pwsh scripts/test-all.ps1`.

## Maintenance
| Command | What it does |
|---|---|
| `install.ps1 -Check [-Json] [-Test]` | zero-token drift report between kit and `~/.claude`; `-Test` also runs all tests |
| `install.ps1 -Sync [-DryRun]` | copy one-sided differences both ways; never touches conflicts |
| `install.ps1 -Pull [-Include a,b]` | bring live changes back into the kit |
| `install.ps1 -Rollback [-BackupDate yyyyMMdd]` | restore a backup and unregister kit mods |

Rules of thumb the kit enforces: the main session finishes work it already has context for; parallel or noisy work goes
to child sessions with a brief that states the goal, not the steps; reading is free, changes stay in scope; code work
goes to opus, non-code to sonnet, mechanical work to haiku; Codex/agy only when you ask.

## Uninstall
`install.ps1 -Rollback`, or copy files back from `~/.claude/archive/kit-backup-<date>/` and remove the kit
entries from `CLAUDE_CODE_PLUGIN_DIRS` in `~/.claude/settings.json`.

## License
MIT, see `LICENSE`. Third-party skills that carry a `SOURCE.md` (source note) keep their original licence.
