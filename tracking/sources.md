# Tracking sources (official only), verified 2026-11-06

Order = priority. For big files read only the TOP (tokens). The command/tool in the `Method` column is enough; do not open a browser.

| # | Source | URL | Method | Status |
|---|---|---|---|---|
| 1 | Claude Code CHANGELOG | https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md | `curl -sL URL \| head -150` (the file is 1.1 MB; only the top versions; read up to the last seen version) | OK 200 |
| 2 | Claude Code releases (atom) | https://github.com/anthropics/claude-code/releases.atom | `curl -sL URL \| grep -E "<title>\|<updated>" \| head -20`: version signal, same content as the CHANGELOG; skip if #1 is enough | OK 200 |
| 3 | API / platform release notes | https://platform.claude.com/docs/en/release-notes/overview (docs.claude.com redirects here) | HTML, 1.2 MB: extract the dates with `curl -sL URL \| grep -oE '<h3[^>]*>[^<]*'`, look at the new ones. Model/tool/limit announcements are here | OK 200 |
| 4 | Claude apps release notes | https://support.claude.com/en/articles/12138966-release-notes | HTML, `<h3>` = date headings (2026-11-05 is the latest). Scope: app/Desktop features | OK 200 |
| 5 | Claude Code docs changelog | https://code.claude.com/docs/en/changelog | 4.6 MB HTML, a copy of #1 → SKIP (only if #1 is unreachable) | OK 200, unnecessary |
| 6 | anthropic.com/news | https://www.anthropic.com/news | No RSS (`/rss.xml` 404). `curl -sL -A "Mozilla/5.0" URL \| grep -oE 'href="/news/[a-z0-9-]+"'` gives the slug list; the date is on the page. Read a new slug with WebFetch | OK 200, no RSS |
| 7 | anthropic.com/engineering | https://www.anthropic.com/engineering | The server HTML has no `/engineering/` links (loaded with JS). Open with WebFetch; if that fails, WebSearch `site:anthropic.com/engineering` | OK 200, curl cannot list it |
| 8 | claude.com blog / resources | https://claude.com/resources/articles (claude.com/blog redirects here) | `/rss.xml` 404. Page via WebFetch; curl cannot list it. Low priority | OK 200, no RSS |
| 9 | Anthropic YouTube | https://www.youtube.com/feeds/videos.xml?channel_id=UCrDwWp7EBBv4NwvScIpBDOA | Atom: `curl -sL URL \| grep -E "<title>\|<published>" \| head -12`. Title/date only; watching videos is the `video-watch` skill, the tracker does not watch, it writes "should be watched" as a suggestion | OK 200 (latest video 2026-09-23) |
| 10 | status.claude.com | https://status.claude.com/history.atom (status.anthropic.com redirects) | Information only; outages are not reported, skip if it yields no kit suggestion | OK 200 |
| 11 | X @claudeai / @AnthropicAI | https://x.com/claudeai | JS shell, no public text; nitter RSS is dead (410) | **MANUAL** |
| 11b | X @ClaudeDevs | https://x.com/ClaudeDevs | X; no public text. If the user gives a post link, try WebFetch | **MANUAL** |
| 12 | Instagram @claudeai | https://www.instagram.com/claudeai/ | Login wall; only a profile summary comes, no post text | **MANUAL** (if the user gives a source link, try WebFetch) |

## Notes
- Recommended scan order (cheap to expensive): 1 → 3 → 4 → 6 → 9; 7/8 once a week is enough (Monday).
- For those without RSS (6, 7, 8): dedup by slug/URL with `seen.json` is required.
- A suggestion (a kit change) comes only from an official source. Community signals (T1-T3) go only into the "Community radar" section; no kit suggestion is written from there, and if the user chooses one it is reviewed separately.
- Do not use any other third-party blog/news site.

## Community signal (official APIs, verified 2026-11-15): once a day, cheap

| # | Source | Method |
|---|---|---|
| T1 | Hacker News (Algolia API) | `curl -s "https://hn.algolia.com/api/v1/search?query=<q>&tags=story&numericFilters=created_at_i>$(date -d '1 day ago' +%s),points>100&hitsPerPage=10"` where q: `claude`, `anthropic`, `mcp`, `agent`. Fields: `title`, `url`, `points`, `objectID` (HN link `news.ycombinator.com/item?id=<objectID>`) |
| T2 | Rising GitHub repos (Search API, 10 requests/min without auth) | `curl -s "https://api.github.com/search/repositories?q=topic:<t>+created:>$(date -d '7 days ago' +%F)&sort=stars&order=desc&per_page=10"` where t: `claude-code`, `mcp`, `claude-skills`. Fields: `full_name`, `stargazers_count`, `description`. Star threshold ≥200 |
| T3 | anthropics GitHub org (official) | `curl -s "https://api.github.com/orgs/anthropics/repos?sort=pushed&per_page=15"`: a new repo (`created_at` in the last 7 days) or releases of `skills`, `claude-plugins-official`, `claude-agent-sdk-*`, `claude-code-action` (`/repos/anthropics/<r>/releases?per_page=3`). T3 is official: it can produce a suggestion |
