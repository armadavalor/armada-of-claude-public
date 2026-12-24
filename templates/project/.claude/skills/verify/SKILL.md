---
name: verify
description: Tries the change in the running app and tries to break it. Use before saying "done" on any work that changes how the app behaves; not needed when only docs or tests changed.
---

# verify

<!-- On first use, fill the <...> slots with commands that really work in this project. Keep it short; add a line when you hit a trap. -->

1. Gate: the typecheck, lint and tests under "Commands" in CLAUDE.md. If red, stop and fix.
2. Run: `<command that starts the app>`; it is ready when you see: `<address, log line or window>`.
3. Go through the changed flow end to end, the way a user does. For a bug fix, follow the exact path where the user saw the bug.
4. Try to break it: empty, odd and very large input; cancel halfway; the same thing twice; a restart. `<project-specific: network drop, second user, mobile width>`
5. Visible work: take a screenshot, open it and look; compare it with the reference in CANONICAL.
6. Report: what you ran, what you saw (the actual output line, the screenshot path), what you did not try. If it did not start, quote the error as is.
