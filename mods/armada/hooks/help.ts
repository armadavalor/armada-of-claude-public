// Command guide shown in the pane (Commands) and by /armada. Pure data + text, no engine access.

export type HelpGroup = 'Armada' | 'Mods' | 'Skills' | 'Session'

export type HelpItem = {
  /** What the person types; also what a pane press puts in the prompt box. */
  command: string
  /** When to reach for it, one short line. */
  when: string
  group: HelpGroup
  /** Text placed in the prompt box on press; absent = a key/gesture, not typeable. */
  fill?: string
  /** A skill not everyone installs: listed only where it is loaded. */
  isOptional?: boolean
}

/** One loaded slash command, as `$.command.list()` gives it. */
export type CommandEntry = {
  name: string
  description: string
  source: 'builtin' | 'plugin' | 'user' | 'mcp'
  plugin?: string
}

const SELF_PLUGIN = 'armada'

export const HELP_FLOW = 'open → /hub → work → /handoff → /clear'

export const HELP_ITEMS: readonly HelpItem[] = [
  { group: 'Armada', command: '/armada', when: 'this guide (text)', fill: '/armada' },
  { group: 'Armada', command: '/hub', when: 'quotas + projects summary', fill: '/hub' },
  { group: 'Armada', command: '/handoff', when: 'end of session: docs/HANDOFF.md note (if there was real work)', fill: '/handoff' },
  { group: 'Armada', command: '/suggestions', when: 'suggestions from your habits + counters, zero tokens', fill: '/suggestions' },
  { group: 'Armada', command: '/brake', when: 'tempo/BRAKE rule on/off (also a button on the hub row)', fill: '/brake' },
  { group: 'Armada', command: '/audit', when: 'weekly/monthly report: tool/product balance, repeated lessons, upkeep, zero tokens', fill: '/audit' },
  { group: 'Armada', command: '/check', when: 'memory health scan, zero tokens · -Strict', fill: '/check' },
  { group: 'Armada', command: '/cleanup', when: 'fix the check warnings, pivot, archive', fill: '/cleanup' },
  { group: 'Armada', command: '/learn-from <source>', when: 'make a playbook skill with minute references from a channel/list/collection', fill: '/learn-from ' },
  { group: 'Armada', command: '/insta-saved', when: 'scan an Instagram collection · what did I save this week', fill: '/insta-saved ' },
  { group: 'Armada', command: '/init-memory <direction>', when: 'set up memory in a new repo (once per repo)', fill: '/init-memory ' },
  { group: 'Skills', command: '/tempo', when: 'weekly limit decision, context base, connectors on/off', fill: '/tempo' },
  { group: 'Skills', command: '/model-routing', when: 'which model and effort for which work', fill: '/model-routing' },
  { group: 'Skills', command: '/project-memory', when: 'rules for the decision, handoff and canonical files', fill: '/project-memory' },
  { group: 'Skills', command: '/grill-me', when: 'test your plan with questions', fill: '/grill-me ' },
  { group: 'Skills', command: '/research-router', when: 'pick the right source and tool for research', fill: '/research-router ' },
  { group: 'Skills', command: '/armada-watch <link>', when: 'watch, transcribe and sum up a video', fill: '/armada-watch ' },
  { group: 'Skills', command: '/codex-worker <task>', when: 'hand work to the Codex quota', fill: '/codex-worker ' },
  { group: 'Skills', command: '/agy-worker <task>', when: 'hand work to the Antigravity quota', fill: '/agy-worker ' },
  { group: 'Skills', command: '/second-account <task>', when: 'hand work to the other account the terminal claude is on', fill: '/second-account ', isOptional: true },
  { group: 'Skills', command: '/tool-routes <tool>', when: 'setup path and pitfalls of outside tools', fill: '/tool-routes ' },
  { group: 'Skills', command: '/rea <file>', when: 'reverse engineering: app, dll, apk, site', fill: '/rea ' },
  { group: 'Skills', command: '/install-anti-slop', when: 'add anti-slop lint rules to a repo', fill: '/install-anti-slop' },
  { group: 'Session', command: '/clear', when: 'task done → new task, clean context', fill: '/clear' },
  { group: 'Session', command: '/context', when: 'see the context before a big task', fill: '/context' },
  { group: 'Session', command: '/btw <question>', when: 'cheap question without tools, leaves the history alone', fill: '/btw ' },
  { group: 'Session', command: '/effort high', when: 'one hard task; then /effort medium', fill: '/effort high' },
  { group: 'Session', command: '/compact <what to keep>', when: 'only if the work must go on in the same context', fill: '/compact ' },
  { group: 'Session', command: '/code-review high', when: 'hunt for bugs in the change before a commit', fill: '/code-review high' },
  { group: 'Session', command: '/simplify', when: 'simplify the changed code', fill: '/simplify' },
  { group: 'Session', command: '/loop 10m <task>', when: 'repeat work at an interval', fill: '/loop 10m ' },
  { group: 'Session', command: 'Esc Esc', when: 'wrong output: rewind, fix the prompt' },
  { group: 'Session', command: '!command', when: 'quick shell output (no model turn)' },
]

export const HELP_GROUPS: readonly HelpGroup[] = ['Armada', 'Mods', 'Skills', 'Session']

const commandName = (i: HelpItem): string => i.command.replace(/^\//, '').split(' ')[0] ?? ''
const OWN_NAMES: ReadonlySet<string> = new Set(HELP_ITEMS.map(commandName))

/**
 * The other mods' slash commands, each with the description it registered.
 * Namespaced (`plugin:cmd`) commands are marketplace plugins and skills, not mods.
 */
export function modHelpItems(commands: readonly CommandEntry[]): HelpItem[] {
  return commands
    .filter(c => c.source === 'plugin' && c.plugin !== SELF_PLUGIN && !c.name.includes(':') && !OWN_NAMES.has(c.name))
    .map(c => ({ group: 'Mods' as const, command: `/${c.name}`, when: c.description.trim() || c.plugin || 'mod command', fill: `/${c.name}` }))
    .sort((a, b) => a.command.localeCompare(b.command))
}

/** The whole guide: fixed Armada and Session rows around the mods loaded now. */
export function helpItems(commands: readonly CommandEntry[]): HelpItem[] {
  const mods = modHelpItems(commands)
  const names = new Set(commands.map(c => c.name))
  const own = HELP_ITEMS.filter(i => !i.isOptional || names.has(commandName(i)))
  return HELP_GROUPS.flatMap(group => (group === 'Mods' ? mods : own.filter(i => i.group === group)))
}

/** Markdown cheat-sheet for /armada. */
export function helpText(items: readonly HelpItem[]): string {
  const sections = HELP_GROUPS.flatMap(group => {
    const rows = items.filter(i => i.group === group).map(i => `- \`${i.command}\` — ${i.when}`)
    return rows.length ? [`### ${group}`, ...rows, ''] : []
  })
  return [`**Daily flow:** ${HELP_FLOW}`, '', ...sections, '**Commands** in the panel (shortcut `k`) opens and closes this list; pressing a row puts its command in the prompt.'].join('\n')
}

// --- /check + /init-memory argument handling

export const CHECK_FLAGS = ['-Strict', '-Gate'] as const
export const DIRECTION_MAX_CHARS = 200

/** Whitelisted project-memory.ps1 switches (case-insensitive) and anything refused. */
export function parseCheckArgs(args: string): { flags: string[]; rejected: string[] } {
  const words = args.split(/\s+/).filter(Boolean)
  const match = (w: string) => CHECK_FLAGS.find(f => f.toLowerCase() === w.toLowerCase())
  const flags = [...new Set(words.map(match).filter((f): f is (typeof CHECK_FLAGS)[number] => Boolean(f)))]
  return { flags, rejected: words.filter(w => !match(w)) }
}

/** One-line project direction for `init -Direction`, or null when empty. Quotes and newlines dropped. */
export function parseDirection(args: string): string | null {
  const direction = args.replace(/[\r\n"`]+/g, ' ').replace(/\s+/g, ' ').trim()
  return direction ? direction.slice(0, DIRECTION_MAX_CHARS) : null
}
