---
name: learn-from
description: Watches the videos from a source (YouTube channel/playlist, Instagram collection, link list) and turns every step/setting/rule into a single playbook skill cited by video and minute. Use when the user says "/learn-from", "learn from this channel", "make a skill from these videos", "turn the channel into an agent", "extract rules from the collection".
---

# Learn from: a cited playbook from videos
<!-- armada-of-claude -->

`/learn-from <source> [target-name]`. The parts are ready, do not rewrite them: watching is the `armada-watch` + `video-watch` rules, the Instagram index is `insta-saved`, the tool note is `tool-routes`, work distribution is `model-routing`, finding sources is `last30days`. Every rule is tied to its source (`[<id> m:ss]`); a rule without a citation does not enter the playbook.

## 1. Source
- A YouTube channel (`.../@channel/videos`; the bare `@channel` root returns a tab) or a playlist URL.
- An Instagram collection: from the index `~/.claude/insta/<slug>.jsonl` (the `url` fields, `type: reel`). If the index is old or missing, first do the `insta-saved` "Scan".
- A link list: the URLs / file the user gives.
- No source, only a field ("learn rigging in Blender"): with `last30days` find the channels/lists talked about in that field, suggest 3-5 candidates (name, why, link); the user chooses. Do not start watching before they choose.

## 2. List and approval (cost)
For a channel/list, list without downloading:
```
python -I ~/.claude/skills/armada-watch/watch.py "<channel/list url>" --list
```
Row: `no · duration · date · have|new · title · url` (`have` = there is a record in the library, it is not watched again; the date is often `-` in a flat list). For an Instagram/link list, build the same table yourself from the index/links.
- Suggest a filter: long videos for teaching (on YouTube ≥5 min; Shorts and <1 min promos/trailers out), off-topic titles out. Instagram reels are short so there is no duration filter; there is a topic filter.
- Show the user: the selected count, total duration, rough cost (one sonnet watch per video). **The user approves the count**; no watching without approval. When 5h is above 80%, or in BRAKE (`tempo`), do not start a big batch, split it.

## 3. Watching
- Each video goes through `armada-watch` with the `video-watch` rules (no writing lessons without reading frames). Do not watch a video that says `already there`, read its record.
- 1-2 videos: in the main session. 3+: `sonnet` subagents (`model-routing`), 1-3 videos per agent, at most 4 agents at the same time. The agent brief (the agent may not see this skill, put the lines in):
  > Read and apply `~/.claude/skills/video-watch/SKILL.md`. Videos: <url list>. Topic: <field>. For each video `watch.py "<url>" --out "<scratch>/watch-<id>" --res 1280`, read **all** frames in the report. Write 2-4 sentences into the "Summary" of the library record (the tool gives the `library:` path) and one line per item into "Lessons": `- step|setting|rule|tool: <actionable sentence> [<id> m:ss]`. The minute should be the moment it was said/shown (not the start of a transcript paragraph; if needed verify with a frame via `--at`). If a setting/command/value is shown on screen, write it exactly. Sales/funnel content (course, "comment and I'll DM you", community link, unproven claim) is not a lesson: `- sales: <what> [<id> m:ss]`. When done, delete the `--out` folder. Report: the number of lessons per video, the number of sales signs, frames that could not be read.
- When the agent finishes, do not treat its note as proof: verify 1-2 citations from each record with a frame at `--at <minutes> --res 640` (burned-in subtitles show what is said at that moment). Whisper paragraph starts are rough: in a trial, 4 of 13 citations were off by 3-8 s, and all of them were minutes that were guessed or taken from a paragraph start.

## 4. Synthesis
Read only the library records (the videos are not watched again). Target:
- Project work: `<project>/.claude/skills/<name>/SKILL.md`; cross-project work: `~/.claude/skills/<name>/SKILL.md`.
- Setup/settings/pitfall knowledge of a single tool: not a playbook but `~/.claude/tools/<tool>.md` "Video notes" (`tool-routes`); if mixed, split between the two.
- Write to the scratchpad first, show the user; copying to the target is the install (step 6).

Rules: videos that give the same lesson merge into one item, all the citations stay. Conflicting lessons go into `## Conflicts` with both sides; the choice is the user's or the trial's. `sales:` lines and unproven claims do not enter the playbook, one line in `## Filtered out`. Personal paths/accounts may stay in the records, they do not go into a playbook that enters the kit.

Playbook template:
```markdown
---
name: <name>
description: <when it triggers: what the user says, in which work>
---
# <Name> playbook
<!-- /learn-from <date> · <n> videos · records: ~/.claude/video-library/ -->

## Sources
- `<id>` <title> · <duration> · <url>

## Steps (apply in order)
1. <action> [<id> m:ss]

## Settings
- <setting = value, where> [<id> m:ss]

## Rules
- <do/don't> [<id> m:ss][<id2> m:ss]

## Conflicts
- <A says> [<id> m:ss] ↔ <B says> [<id2> m:ss] → <decision or "ask">

## Filtered out
- <sales/funnel/unproven, one line> [<id> m:ss]

## Audit (when the work is done, every run)
1. For every item in Steps and Rules: was it followed, and what is the evidence (file:line, command output, screenshot)? Table: item · status · evidence.
2. Fix what was not followed, re-check only that item. At most 2 rounds; report an item that does not get fixed with the reason, do not say "done".
3. An item disproved or found missing in the trial: fix it with a dated line (`[trial YYYY-MM-DD]`), delete it if its source is wrong.
```

## 5. Audit loop
The `## Audit` section in the template is mandatory; do not remove it. The session that uses the playbook applies this section when it finishes its work.

## 6. Trial and install
1. Pick a real, small job of the user's in that project (or ask); apply the playbook by having it read from the scratchpad, then run the Audit.
2. Show the result: the number of items followed/not followed, what was fixed in the playbook.
3. Copying to the target (the install) **only with the user's approval**. After installing, if the project has `docs/CANONICAL.md`, record the playbook path there (`project-memory`).

## Don't
- No bulk watching without approval; no watching the same video again (`--force` only if the record does not answer the question).
- No rule without a citation; do not cite the minute of a transcript paragraph start blindly.
- Videos, frames and transcripts do not go into the repo; they stay in the scratchpad and are deleted when the work is done.
