<!-- status: active -->
# Canonical paths

The ONE valid place of each asset. If a logo, color, schema, main module etc. is not listed here, Claude asks instead of guessing.
When something changes: the old file goes to `_archive/`, this table is updated and a row is added to DECISIONS (all in one commit).

| Asset | Valid path | Note |
|---|---|---|
| Memory | docs/ | HANDOFF, DECISIONS, CANONICAL, LESSONS, LICENSES |

## Exceptions
<!-- Paths that look like an archive/copy by name but are ACTIVE on purpose: "- `path/` | why". The check and the gate do not count them as archive/temp. E.g. `deploy/backup/` (backup scripts), `public/x-final-64.webp` (published asset). Give a new file a proper name instead of an exception. -->

## Expiring
<!-- Things that end or renew: "- YYYY-MM-DD | what | note". A warning shows at session start from 30 days before. E.g. domain name, SSL, API key rotation, trial version. -->
- {{DRILL}} | Restore drill | /cleanup drill: bring one asset back from _archive/ and from the pivot tag, then undo it
