# Review red lines
<!-- /code-review reads this file (REVIEW.md in the root and parent folders). 5-10 lines; write what is specific to the project, not general good practice. -->
- Money/payment and auth code: tests + human approval on every change; check amount calculations for rounding errors.
- A committed migration is not edited; a migration that deletes data does not pass without a rollback step.
- Secrets (keys, tokens) do not go into code or logs; error details do not leak to users.
- External input (request, file, webhook) is validated at the boundary.
- Visual change: not done without a screenshot compared with the CANONICAL reference.
- <project-specific: untouchable file / API contract / performance budget>
