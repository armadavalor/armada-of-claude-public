<!-- status: active -->
# Review log

Tracks information that goes stale. If a row's date is older than 30 days, `install.ps1 -Check` reports `review-due`.
After verifying, update only the date in the last column. The text of the source files does not change.

| Item | Where | Current value | Last verified |
|---|---|---|---|
| Model aliases (haiku/sonnet/opus/fable) | CLAUDE.global.md, model-routing, llm-council `CLAUDE_MODELS` | opus = 5.6, sonnet = 5.6, haiku = 5.5, fable = 5.2 (platform models overview) | 2026-12-22 |
| Prompt guidance (do new models loosen the rules) | CLAUDE.global.md, rules/core.md, agents/ | Opus/Sonnet 5.6 guidance + Claude Code best-practices "What you can stop doing" | 2026-12-22 |
| Latest version of the Codex Sol/Astra series | skills/codex-worker, mods/llm-council | `gpt-6.2-sol`, `gpt-6.3-astra` (models_cache.json) | 2026-12-22 |
| agy model table ("agy models") | skills/agy-worker | agy models, 2026-10-08 | 2026-10-08 |
| model, effort, autoCompactWindow (per plan) | profiles/*.json | main session opus, model default medium; max100 auto (400k), pro20 250k | 2026-12-22 |
| `rate_limits.seven_day` / `five_hour` fields | statusline-pace.ps1 | on record | 2026-11-01 |
| Research MCP addresses (context7, deepwiki) | install.ps1 | on record | 2026-11-01 |
| uv tools (markitdown, whisper-ctranslate2) | install.ps1 | on record | 2026-11-01 |
| Codex/agy quota line parsing (`parseCodexLine`) | mods/armada | on record | 2026-11-01 |
| `claude-code` mod API | mods/armada | on record | 2026-11-01 |
| Haiku 5.5: `claude-haiku-5-5`, 1M context, $0.10/$0.50 MTok (prompts ≤100K only; above that $0.50/$2.50) | CLAUDE.global.md | official price/model page, 2026-11-01 | 2026-11-01 |
| `idleCompaction` (default true, ≥200k tokens, ~1 h idle; v2.1.290+) ↔ cache-tax | README.md, mods/cache-tax | suggestion pending; settings schema not verified separately | 2026-11-01 |
