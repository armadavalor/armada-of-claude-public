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
- Commit message `<type>: <description>` (feat, fix, refactor, docs, test, chore, perf, ci). New branch: `git push -u`.

## Token discipline (every agent)
- Test/build/lint output through quiet reporters piped to `| tail -40`; read large files in ranges.
- Stay inside the files and sources named in the task; no unrequested exploratory reading or web research.
- Reviewer/planner/TDD agents only when the task or user asks (security code above excepted).
