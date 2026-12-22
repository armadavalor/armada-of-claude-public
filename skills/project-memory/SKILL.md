---
name: project-memory
description: Read when working in a project with docs/DECISIONS.md, HANDOFF.md, CANONICAL.md, LESSONS.md, when looking for the valid path of an asset (logo, color, schema, main module, prompt), when you see conflicting information or an old decision, in a new or memory-less project, or when looking for Armada kit paths. For archiving/pivot/freeze see the cleanup skill.
---

# Project memory

Goal: in a long project, old decisions, old designs and wrong beliefs must not leak into new work.

## Order of truth
code > `docs/DECISIONS.md` (ACTIVE rows only) > `docs/HANDOFF.md` > agent memory / old chat. On a conflict, go with the code, write the result to DECISIONS and say so in the report.
Agent memory (`MEMORY.md`) is not presented to the model as instructions: a firm rule (prohibition, permission, git rule) is written to CLAUDE.md, not to memory. Claude Code warns when the index exceeds 200 lines / 25 KB; simplify it before that.

## Assets
Logo, color, schema, main module, prompt: only the path in `docs/CANONICAL.md` is valid. If it is not there, do not guess, ask. The reference image of visual work (mockup, screenshot, render) is also kept in CANONICAL as a path; visual work is "done" = a screenshot/render of the output + a comparison with this reference.

## The archive is invalid
The `_archive/`, `archive/`, `old/`, `legacy/` folders and files carrying `<!-- status: archived -->` are not read, not copied, not taken as examples (exception if the user explicitly asks for that file). If one shows up in a search, ignore it. WHY.md may be read.

## File hygiene
- A trial file is written to the scratchpad, not to the repo. Do not create files named `-final`, `-v2`, `copy`: overwrite or archive.
- On a direction change (pivot), the DECISIONS row + moving the old asset under `_archive/YYYY-MM-name/` (with WHY.md next to it) + the CANONICAL update are done in one commit. Steps are in the `cleanup` skill.
- If the same lesson is learned twice, it is promoted from LESSONS to the DON'T section of the project CLAUDE.md.

## Init and scan
- New or memory-less project: `pwsh ~/.claude/project-memory/project-memory.ps1 init <repo> -Direction "..."` (does not touch existing files).
- Health scan, zero tokens: `pwsh ~/.claude/project-memory/project-memory.ps1 check <repo>`. The pre-commit gate is `check -Gate`.

## Armada of Claude
The name of this setup; a general improvement mode that moves to another account. Source: the kit's git repo; the path of the clone on this machine is `kitPath` in `~/.claude/armada-kit.json` (install.ps1, README). It contains the memory templates (`templates/project/`), `project-memory/project-memory.ps1`, `/cleanup`, the `mods/armada` dashboard (`/hub`, `/handoff`; projects are entered with `claude plugin configure armada@inline`). The old ECC rules, skill junctions and settings backup are in `~/.claude/archive/`; to restore, `archive/restore-skill-junctions.ps1`.
Contributing to the kit: write a line to `kit/INBOX.md`, do not edit kit files directly.
