// New-project checklist for the band: which setup steps this folder still lacks. Pure; register.tsx gathers the facts.
import type { FirstStep } from '../types'

export type SetupFacts = {
  readonly isRepo: boolean
  readonly hasClaudeMd: boolean
  readonly hasMemory: boolean
  readonly isListed: boolean
}

export const FIRST_STEPS_TITLE = 'New project: first steps'
export const FIRST_STEPS_FOOTER = 'When all are done: `/check`; at the end of a session: `/handoff`.'

/** The whole list with done marks, or null when the folder is fully set up (nothing to show). */
export function firstSteps(f: SetupFacts): FirstStep[] | null {
  const steps: FirstStep[] = [
    { key: 'git', text: 'Make it a git repo: `git init`', isDone: f.isRepo },
    { key: 'claude', text: '`CLAUDE.md` in the root folder: copy `~/.claude/project-memory/project-CLAUDE.md` and fill it in', isDone: f.hasClaudeMd },
    { key: 'init', text: 'Project memory: `/init-memory <project direction, one sentence>`', isDone: f.hasMemory },
    { key: 'hub', text: 'Add it to the hub: “+ Add project” in the Projects section of the panel (or `claude plugin configure armada@inline` → projects in a terminal)', isDone: f.isListed },
  ]
  // A folder with its own CLAUDE.md or project memory is already in use, not new.
  return f.hasClaudeMd || f.hasMemory || steps.every(s => s.isDone) ? null : steps
}

/** Store key for "Hide": same folder, whatever the case, slash style or trailing separator (Windows). */
export const hideKey = (cwd: string): string => cwd.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
