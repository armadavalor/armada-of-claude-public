---
name: second-account
description: Hand large reading, tests or well-bounded code work to the other Claude account the terminal `claude` CLI is signed in to, while the desktop session stays the orchestrator. Use ONLY when the user says "use the second account"; free quota there is no reason to suggest it.
---

# second-account

The desktop app is signed in to one account, the terminal `claude` to another. This skill gives work to the second one. The worker reads the same `~/.claude` rules and the project files, but it **does not see this conversation**.

Turn it on: copy this folder to `~/.claude/skills/second-account` and start a new session. Turn it off: delete that copy. Use only accounts you are entitled to use.

## Call
From the PowerShell tool (PowerShell 7), not Bash. Write the brief to a UTF-8 file first, then:

```powershell
$w = "$HOME/.claude/skills/second-account/worker.ps1"
& $w -Check                                                            # is it another account? spends no quota
& $w -Spec <brief.md> -Repo <repo> -Out <report.md>                    # read only
& $w -Spec <brief.md> -Repo <repo> -Out <report.md> -Worktree <name>   # code work, in .claude/worktrees/<name>
& $w ... -Resume <session id>                                          # go on with the same work; for code, same -Worktree
```

- Default is opus + medium. Reading that is not about code: `-Model sonnet`; mechanical work: `-Model haiku`; a hard bug: `-Effort high`.
- Long work: run the tool with `run_in_background`.
- The script starts nothing when the CLI is signed out or on the same account. The user signs in themselves, in a terminal: `claude auth login`.

## Brief
GOAL and reason, SCOPE (files), ACCEPTANCE (test or command), DO NOT TOUCH, and decisions made in this conversation that no file holds. For code work add "do not commit, do not push".

## When it comes back
1. Read the report; it is not proof.
2. In the worktree look at `git status` and `git diff`, then run the project's tests yourself.
3. Good: take the change over yourself. Not good: one correction round with `-Resume`; still not good: do it yourself.
4. Then remove the worktree, after checking it holds no unsaved change.

## Limits
- No security/identity, money, migration, deploy, push or PR work. The script blocks plain `git push` and `gh`, but it is no sandbox: code work has an open shell.
- Two sides never write the same files at once. Uncommitted changes and files git does not track are not in the worktree; put their absolute path in the brief when they matter.
- On a limit error stop and tell the user; do not retry.
- The account may belong to an organization: ask the user before giving it a project with an employer's or a client's data.
