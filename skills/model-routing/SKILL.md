---
name: model-routing
description: Read before delegating work (subagent, start_session, Workflow, child session) or when choosing the model/effort. Covers which work goes to haiku, sonnet or opus, the work that must not go to a cheap model, and the extra-quota (Codex, agy, second account) rule.
---

# Model routing

Goal: 2-3 times the work at the same weekly limit. Quality is not traded away: if the classification is wrong, go up.

## When to delegate
The main session does work whose context is already set up itself, no matter how many files it touches. Delegating does not improve the answer; it burns a whole new context, and multi-agent work uses ~15x the tokens. Three reasons to delegate: parallel independent work, noisy output (long logs/tests, wide scans), an independent review by someone who has not seen the author's reasoning. In the orchestrator, the task goes to a child session (`start_session`); the model is chosen with the same table.

## Table
| Model | Work |
|---|---|
| `haiku` | Mechanical transformation in a single file: spelling/format, fixed renaming, JSON/CSV formatting, listing files, short summaries, labeling, log filtering. Examples: "only the FAIL lines from the test log", "label these 40 commits as feat/fix/chore". |
| `sonnet` (medium) | Non-code worker: exploration/mapping, browser verification, documentation, running tests/builds and reporting, dependency upgrades, taking over unfinished work. |
| `opus` (medium) | **Any work that writes or changes code** (user preference: opus medium for code, clearly better than sonnet medium): features, bug fixes, refactors, code review, writing tests, UI code. Bug fixes in existing code, architecture, security/money, hunting a bug of unknown cause, and work where verification matters: `high`. |
| `fable` | The hardest reasoning and long-running work that even Opus `high` cannot do; orchestration, spec, synthesis (only on a plan with Fable access). |

## Rules
- Start with a cheap model for non-code, reversible work. If the output is bad, first look at the context you gave; if files/tests were skipped, raise the effort one step, if the result is wrong with full context, raise the model one step.
- **Do not give** a cheap model: cryptography/authentication, money/points calculations, migrations with data-loss risk, architectural refactors, hunting a bug of unknown cause.
- Worker prompt: goal and reason, acceptance criterion, what must not be touched, known entry points. Describe the result, not the steps; hand over a diagnosis you already know as "check this", not as a rule. For visual work, ask for the target quality explicitly ("make it visually better", the styles to avoid named).
- Savings come from giving non-code work to sonnet/haiku, not from making code cheaper. `medium` is the starting point, not the ceiling. `CLAUDE_CODE_SUBAGENT_EFFORT=medium` (profile): a subagent without a stated effort also runs at medium.
- Parallel exploration (`Explore`/investigator) is `sonnet`.
- Without `model` in `start_session`, the child takes the main session's model (opus). Name the `model` for a non-code child (sonnet or haiku); leave it empty for code work.
- In a Workflow, `effort` follows the work: `low` for a mechanical stage, high only for the hardest verify/judge stage. Main session opus, effort=medium (profile); `/effort high` for hard work. The `/effort` setting is specific to a model: it does not carry over to a new model version. An interrupted workflow is not restarted, it is resumed with `p` in `/workflows`.

## Codex, agy and a second account (extra quotas): only if the user asks
If the user explicitly says "codex", mechanical work, tests, docs and independent review go to the Codex CLI with the `codex-worker` skill. If they say "agy / antigravity / gemini", use `agy-worker` (the old `gemini` CLI login is dead). If they say "use the second account" and the optional `second-account` skill is installed, use that; model and effort follow the table above. Unless the user asks, the workers are Claude agents (the table above).
