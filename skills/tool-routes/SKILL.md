---
name: tool-routes
description: Read before starting work with an external tool (e.g. Blender, Codex, Gemini, Unity), before writing an agent/child brief for these tools, or when a new lesson/video note about a tool comes up. Says where the user's accumulated per-tool setup paths, pitfalls and quality rules (the routes) live and the update rule.
---

# Tool routes
<!-- armada-of-claude -->

User-specific, cross-project tool knowledge lives in `~/.claude/tools/<tool>.md` files, one file per tool. This folder is outside the kit: the kit does not install, sync or delete it. Which routes exist: `ls ~/.claude/tools/`. If the folder or the tool file is missing and the user works with that tool, create it from the `template.md` next to this skill.

Rule:
1. Before starting, read the relevant file; if you are writing a brief, put the needed lines into the brief (the child may not see this file).
2. If the work produces a new lesson (a pitfall, a setting that works, a user decision), add one dated line to the same file; delete the item that was disproved. Keep the file from bloating: not a summary, "do this/don't do that".
3. When a video is watched (`video-watch`), the output goes into the file's "Video notes" section as 3-8 actionable items; the lasting ones move to "Technical lessons".
4. A project-specific pipeline (e.g. a game's import settings) stays in that project's repo, only a pointer goes here.
5. If a general lesson that helps everyone belongs to the kit, write a line to `kit/INBOX.md`; a route file may hold personal paths/accounts but they do not go into the kit.
