// New-project checklist for the band: which setup steps this folder still lacks. Pure; register.tsx gathers the facts.
import type { FirstStep } from '../types'

export type SetupFacts = {
  readonly isRepo: boolean
  readonly hasClaudeMd: boolean
  readonly hasMemory: boolean
  readonly isListed: boolean
}

export const FIRST_STEPS_TITLE = 'Yeni proje: ilk adımlar'
export const FIRST_STEPS_FOOTER = 'Hepsi bitince `/kontrol`; oturum sonunda `/devir`.'

/** The whole list with done marks, or null when the folder is fully set up (nothing to show). */
export function firstSteps(f: SetupFacts): FirstStep[] | null {
  const steps: FirstStep[] = [
    { key: 'git', text: 'Git deposu yap: `git init`', isDone: f.isRepo },
    { key: 'claude', text: 'Kök klasöre `CLAUDE.md`: `~/.claude/hafiza/project-CLAUDE.md`’yi kopyala, doldur', isDone: f.hasClaudeMd },
    { key: 'kur', text: 'Proje hafızası: `/kur <projenin yönü, tek cümle>`', isDone: f.hasMemory },
    { key: 'hub', text: 'Hub’a ekle: paneldeki PROJELER kartında “+ Proje ekle” (ya da terminalde `claude plugin configure armada@inline` → projects)', isDone: f.isListed },
  ]
  // A folder with its own CLAUDE.md or project memory is already in use, not new.
  return f.hasClaudeMd || f.hasMemory || steps.every(s => s.isDone) ? null : steps
}

/** Store key for "Gizle": same folder, whatever the case, slash style or trailing separator (Windows). */
export const hideKey = (cwd: string): string => cwd.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
