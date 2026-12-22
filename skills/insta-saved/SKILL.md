---
name: insta-saved
description: Reads the posts the user saved to Instagram collections and keeps them in a local index. Use when the user says "my Instagram saves", "scan the collection", "what did I save / add this week / this month", "watch what I saved". Access is only through Claude in Chrome (the user's own signed-in Chrome).
---

# Instagram saves
<!-- armada-of-claude -->

Run only when the user asks. No scheduled/background scans, bulk downloads or fast scrolling: Instagram may flag the automation.

## Settings (personal, outside the kit)
`~/.claude/insta/settings.json`. If it is missing, ask the user for their username and which project looks at which collection, then create it:
```json
{
  "username": "<instagram username>",
  "collections": { "<slug>": "/<username>/saved/<slug>/<id>/" },
  "projects": { "<project folder>": ["<slug>", "<slug>"] }
}
```
Collection links are read from `https://www.instagram.com/<username>/saved/`. Which collection: the one the user named; otherwise the `projects` entry that matches the working folder; otherwise ask.

Index: `~/.claude/insta/<slug>.jsonl` per collection, one post per line: `shortcode, url, author, type (reel|post), caption (start of the alt text), first_seen, baseline`. Only the helper script writes the index.

## Scan ("scan", or when the index is too old for the period asked about)
1. Load the tools in one ToolSearch: `select:mcp__claude-in-chrome__tabs_context_mcp,mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__read_page,mcp__claude-in-chrome__find,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__tabs_close_mcp`. The built-in browser pane (`mcp__Claude_Browser__*`) is not used.
2. Open the collection link with `navigate` in a **new tab** (`newTab: true`). If a login page appears, stop: tell the user to sign in to Instagram in Chrome themselves. Do not type a password or sign in.
3. Wait 3-4 s; find the `main` ref with `read_page depth: 2` (`find` does not find it), then read it with `read_page ref_id: <main>`. Write the post lines (link + the image below it) as they are to a file in the scratchpad; the other lines are not needed. Each post is a `link href="/<author>/reel|p/<code>/"` line with an `image "<alt text>"` line below it. The list is in **save order** (most recently saved on top); the page does not show the save date.
4. Dry run: `pwsh ~/.claude/skills/insta-saved/insta.ps1 add -Collection <slug> -InputFile <file> -DryRun`
   - `STATUS: reached-known` → enough, go to step 5.
   - `STATUS: continue` (there are new posts but no known code was reached) → scroll once (`computer scroll`, 5-10 ticks), wait 3-5 s, read `main` again, **overwrite** the file, dry run again. At most 10 rounds; if you hit the limit, tell the user.
   - `STATUS: baseline` (no index) → no scrolling, or 2 rounds at most; the first scan is only a starting mark.
5. Write once with the last read: the same command without `-DryRun`. (Do not run a real `add` in the rounds in between: the posts it writes become "known" and the new ones below them are missed.)
6. Close the tab with `tabs_close_mcp`. Report the result: the new posts, or "nothing new".

Baseline: the first scan writes every visible post with `baseline: true`; their real save date is unknown, so they do not count for "this week/this month". Tell the user this in one sentence after the first scan. New posts in later scans get `first_seen` = the day of the scan; the date is only as accurate as the scans are frequent.

## "What did I add this week / this month"
Scan first (unless the user said "don't scan, use the index"), then:
`pwsh ~/.claude/skills/insta-saved/insta.ps1 list -Collection <slug>[,<slug>] -Days 7` (`-Days 30` for a month). Include the baseline `NOTE:` line from the output in the answer. List the posts briefly as author + start of the caption + link.

## "Watch these"
Run the `armada-watch` skill for each selected post (give it the link; its rules apply). For a batch, go one by one, once the user has confirmed the number. This skill does not download video.

## Don't
- Do not call Instagram's internal API with `javascript_tool`, and do not read or imitate network requests; only `read_page`/`find`/scrolling.
- Do not open posts to like, comment, save or edit collections; only read the page.
- Personal names, collection IDs and project paths are not written to the kit; only to `~/.claude/insta/`.

Self-test: `pwsh ~/.claude/skills/insta-saved/insta.test.ps1` → `OK`.
