---
name: llm-council
description: Read this if the user asks for a multi-model consultation, such as "council", "ask the models", "consult the models", "what would Fable/Opus/Codex say". Describes the llm-council mod's /council command and the mcp__llm-council__convene tool.
---

# LLM council

Consults several models together on one question and produces a shared decision. Everything runs in this session; the user watches live in the **Council · round table** panel on the right. No separate window is opened.

## When
Only when the user explicitly asks for a council/multi-model opinion. Do not convene on your own: every meeting is a 3+ round call to several models.

## How
- The user can type it themselves: `/council <topic>`. An empty `/council` opens or closes the panel.
- Stopping: `/council stop` or the **Stop** button in the panel; the running member processes are closed and the table is cleared.
- The Codex member runs in an empty temporary directory, with a prompt wrapped in a ban on reading files.
- If you start it, call the `mcp__llm-council__convene` tool with `{ "topic": "<question + needed context>" }` (load it with ToolSearch). The tool returns immediately; when the decision is ready it comes to you in a separate message. Pass on the decision, the dissenting views and the confidence briefly.
- Put the context in the topic: members do not see the conversation, only the `topic` text.

## Meeting settings (pass parameters, do NOT edit files)
Duration, effort and member selection are **per meeting**: given as tool arguments or `/council` flags. Do not edit `council.config.json` or the mod files for these; no restart is needed. (Editing a mod file reloads the mod and cuts off a running meeting.)
- `minutes` (1-30): if not given, a single cross-evaluation round. If given, extra rounds while budget remains (at most 4); when the budget runs out or the opinions converge (everyone ranks the same opinion first), the chair synthesizes. 30% of the budget is reserved for the chair; each call's timeout comes out of the remaining budget (a single call at most 10 min).
- `effort` (low|medium|high|xhigh|max, default high): goes to Claude as `effort` and to Codex as `model_reasoning_effort`, at the closest level the model supports.
- `members`: a config id (`sol`, `astra`, `terra`, `fable`, `opus`) or a FULL model name (`gpt-6-luna`, `claude-sonnet-5-6`); effort per member like `"opus:xhigh"`. A model outside the config becomes a temporary member of that meeting. `"codex"` = the first (strongest) model in the Codex list; if the user means a specific Codex model, use its full name. The current name list is in the tool description and in `/council --help` (the Codex list is read live from `~/.codex/models_cache.json`).
- Example tool call: `{ "topic": "…", "minutes": 10, "effort": "xhigh", "members": ["astra", "opus"] }`.
- Example command: `/council --minutes 10 --effort xhigh --members astra,opus <topic>`. Flags come before the topic.

## Protocol (karpathy/llm-council + revision)
1. Independent opinion: each member writes separately, with a CONFIDENCE at the end.
2. Anonymous cross-evaluation: everyone critiques the opinions labeled "Opinion A/B…", writes a revised opinion and a FINAL RANKING.
2'. If `minutes` was given, extra rounds: members re-evaluate the previous round's revised opinions in the same anonymous format.
3. Chair synthesis (Fable; if absent, the first Claude): Decision · Reasoning · Dissenting views · Confidence %.

A member that errors or times out drops out, the council goes on. If only one voice is left, stage 2 is skipped.

## Members and files
- Members: `kit/mods/llm-council/council.config.json`. To add a PERMANENT member (if the user asks), add an object to the list: `via` = `model` (Claude alias: fable/opus/sonnet), `codex` (Codex CLI) or `ollama` (local); `model: "auto"` picks the strongest available one at meeting time.
- Each meeting: `kit/mods/llm-council/runs/<id>/events.jsonl` (all events) and `result.md` (the decision).
