# tracking: daily news tracker

Scans the official Anthropic/Claude channels (+ HN, rising GitHub repos, the anthropics org: "Community radar") once a day and **suggests** news that could improve the kit (it does not apply anything). Report: `reports/YYYY-MM-DD.md`. If there is nothing new, a single line "nothing new".

Files: `sources.md` (sources + how to read them), `daily-news.md` (the task prompt), `seen.json` (dedup), `reports/`.

## Setup (another machine/account)
With the Claude desktop app open, in a session in the kit folder:
> Create a daily task with the `scheduled-tasks` MCP: taskId `armada-daily-news`, every day at 09:30, cwd = this kit folder, model sonnet, effort low, prompt = "Read `tracking/daily-news.md` and apply it exactly."

(`create_scheduled_task` cron: `30 9 * * *`, local time.) Then try it once with `run_scheduled_task`. If the app is closed, the task runs the next time it opens.

## Cost
One sonnet/low turn per day. With nothing new: a few small `curl | head` calls + a one-line report (cheap). With news: the relevant parts of the kit files are read for matching (medium). Ceiling: about 7 turns per week.

## Notes
- X and Instagram give no public text → manual (see `sources.md`).
- If a source changes, update only `sources.md`.
- Wiring into the hub: `mods/` is not changed from this folder; the report writes it in the "Hub wiring suggestion" section.
