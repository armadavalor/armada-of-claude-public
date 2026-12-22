# AGENTS.md: for Codex (<PROJECT NAME>)

Codex is a **helper worker** in this project; Claude Code is the orchestrator. Tasks come from Claude and results go back to Claude.

## Read first
`CLAUDE.md` (architecture, conventions, commands, the Don't list). `.claude/rules/*.md` if present.

## Hands off (leave to Claude)
- <core engine / state / domain logic folders>
- <auth, payments/points, security>
- <schema and migration files>
- <version/changelog files>
- The meaning of user-visible text (only move/extract it, do not rewrite)

## Required
- <project-specific bans: e.g. no toUpperCase without a locale, no emoji, do not touch global CSS>
- Before finishing: `<typecheck command> && <lint command> && <test command>`. If it is red, the task is not done.
- Do NOT commit. The diff stays in the working tree and Claude reviews it.
- Change only what the task covers; reading any other file you need is fine.

## Final report (last message, short)
1. Changed files (list of paths)
2. What was done, one paragraph
3. Test/typecheck/lint result (summary line only)
4. Anything you are not sure about
