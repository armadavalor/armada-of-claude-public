<!-- status: active -->
# Decisions

Append-only. Rows are not deleted or edited: if you change your mind, add a NEW row, put the old row's No in its `Replaces` column and set the old row's Status to `SUPERSEDED`.
Threshold: "Would it hurt if I did not know this in a month?" If yes, write it down. Claude gets the last 15 ACTIVE rows automatically at session start.

| No | Date | Status | Decision | Replaces | Source |
|---|---|---|---|---|---|
| D-001 | {{DAY}} | ACTIVE | Project memory lives in docs/: HANDOFF, DECISIONS, CANONICAL, LESSONS. Everything old or abandoned goes under `_archive/`. | - | init |
