# Core rules

## Code
- Follow the surrounding code's conventions (naming, structure, file size). Where there are none: simplest working solution, no speculative abstraction, immutable data, named constants over magic numbers.
- Handle errors explicitly at boundaries, never swallow them; validate external input.

## Security
- No secrets in code (env vars only), parameterized SQL, sanitized HTML, no error detail leaked to users.
- Auth, payments and user-data code gets a reviewer pass before commit.

## Verification (before saying "done")
- New logic: write the test for the behavior that matters first. Bug fix: reproduce with a failing test, then fix. No coverage chase.
- Run typecheck + lint + the relevant tests. Red = not done. Report the actual output line, never "should pass".
- Frontend/design change: check it in the browser or a screenshot.

## Git
- Commit message `<type>: <description>` (feat, fix, refactor, docs, test, chore, perf, ci). New branch: `git push -u`. No force-push to a shared branch: it drops other people's commits.

## Token discipline (every agent)
- Shell: use absolute paths or `git -C <repo>` instead of `cd`; a `Read(...)` deny rule on the archive folder can reject harmless read commands that contain `cd`.
- Test/build/lint output through quiet reporters, usually `| tail -40`; when it is red, read the whole failure.
- Scope limits what you change, not what you read: follow callers, tests and docs as far as the task needs. Files and leads named in the task are the starting point.
- A fresh reviewer agent pays off on risky or large changes; a second agent on the same task does not.
