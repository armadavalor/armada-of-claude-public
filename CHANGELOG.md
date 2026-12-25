# Changelog

## 1.38
- `armada` 0.22.0: if the terminal `claude` is signed in to another account than the desktop app, the hub shows that account's own quota card: plan, 5-hour and weekly use, resets, when it was read. It comes from `claude -p /usage`, costs no tokens and is read about every 15 minutes while the hub is open. With one account nothing changes. Four cards sit in two rows of two.
- `armada` fix: Claude limits are cached per account, so a terminal session on another account cannot change the main card or the BRAKE warning.
- Optional: `templates/optional/second-account`, a skill that hands work to that second account. It is off until you copy it to `~/.claude/skills/`; then it also shows in the command guide.

## 1.37
- `armada` 0.21.1: quota cards no longer guess when a window fills. The weekly one shows its reset day and hour ("Sat 09:00 · 1d 12h left"), the 5-hour one the time left.
- New projects get a short `verify` skill (`.claude/skills/verify`): run the app, go through the changed flow, try to break it, report what you saw. Fill in the project's commands on first use. `/init-memory` adds it to an existing project too, and leaves files you already have alone.

## 1.36
- `tempo`: `deniedMcpServers` may not close a connector in the desktop app; turn it off in the app there.
- `core.md`: use absolute paths or `git -C` instead of `cd`; the archive read ban also rejected harmless commands that contained `cd`.
- `model-routing`: name the `model` when a child session does non-code work; left empty, it inherits the main session's model.
- `research-router`, `cleanup`: descriptions are quoted so strict YAML parsers can read them.

## 1.35
- `armada` 0.21.0, new hub: flat dark cards in the kit's green. Each provider (Claude, Codex, Antigravity) has its own quota card with its mark and a usage ring; one, two or three cards share the row, one without numbers takes no room, and a narrow pane stacks them. Kit, skills, Audit and Commands are icon buttons that open their own card.
- The Antigravity weekly quota is read now, without spending tokens.
- The command guide gained 14 missing commands and a Skills group.
- Scrolling with a card open no longer throws the pane back up.

## 1.34
- **Everything is in English now**: rules, skills, commands, file names, panel text. Claude still answers in your language.
- Renamed: `/devir`→`/handoff`, `/kontrol`→`/check`, `/kur`→`/init-memory`, `/oneriler`→`/suggestions`, `/denetim`→`/audit`, `/temizlik`→`/cleanup`, `/ogren`→`/learn-from`, `/insta-kayit`→`/insta-saved`, `/silme-onay`→`/approve-delete`, `/donanim`→`/hardware`, `/kovan`→`/hive`, `/armada-tema`→`/armada-theme`; `docs/DEVIR|KARARLAR|KANONIK|DERSLER.md`→`HANDOFF|DECISIONS|CANONICAL|LESSONS.md`, `_arsiv/`→`_archive/`; `hafiza/hafiza.ps1 kur|kontrol`→`project-memory/project-memory.ps1 init|check`; `FREN`→`BRAKE`.
- **Upgrading from 1.30 or 1.33**: run `install.ps1 -Rollback` (drops the old mod entries), then install again, and delete the old skill folders `arac-rotasi`, `armada-izle`, `insta-kayit`, `model-secimi`, `ogren`, `proje-hafizasi`, `temizlik`, `video-izle` from `~/.claude/skills/`. In each project rename the docs and `_arsiv/` as above, then run `/init-memory` again; it leaves existing files alone.
- `armada` 0.20.0: the kit version shows again. The mod's `/tempo` command clashed with the kit's own `tempo` skill and took the rest of the start-up with it; the command is `/brake` now. The hub draws last known values at once, runs no process while it is closed, has a cleaner layout, and no longer nags about compacting.
- `armada-theme`: the tag typing itself out to `.armada` is the only motion left. In a 15 s headless Chrome run the scene went from 2139 ms of main-thread work to 15 ms.
- `hive`: a prompt dropped after you press Esc is sent again once you write, instead of leaving the loop stuck. `reflect`: two sessions saving a lesson at once no longer overwrite each other.
- `scripts/test-all.ps1` also runs `claude plugin validate --strict` on every mod.

## 1.33
- Opus/Sonnet 5.6 move: rules written for older models that held the new ones back are relaxed. Reading is free, changes stay in scope; on small ambiguity pick the sensible option, continue and say so; `medium` effort is a start, not a ceiling; quota pressure never lowers code quality.
- max100: auto-compact, Bash output and workflow size follow Claude Code defaults. `null` in a profile removes the key from live settings. Needs Claude Code 2.1.354 or later.
- New skills: `armada-izle` (video watching tool, Windows), `ogren` (playbooks from videos with timestamped citations), `insta-kayit` (your own saved Instagram collections, only through Claude in Chrome).
- Profiles no longer block any connector. If you installed 1.30, the Figma, HeyGen, Google Drive, Higgsfield and ElevenLabs entries stay in `~/.claude/settings.json` → `deniedMcpServers`; delete them if you do not want them.
- Fixes: the panel shows the kit version again; `worker-opus` now asks for the root cause instead of a symptom patch; Codex models follow the latest of each series instead of fixed names.

## 1.30
- First public release. Installer, plan profiles, global rules, tempo status line, worker subagents, project memory (`hafiza`), skills and mods (`armada`, `cache-tax`, `reflect`, `savvy`, `donanim`, `ponytail-fold`, `llm-council`; optional `kovan`, `armada-tema`; off by default `blast-radius`).
