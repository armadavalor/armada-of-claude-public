import { expect, test } from 'claude-code/testing'

import type { CommandEntry } from './help'
import { HELP_ITEMS, helpItems, helpText, modHelpItems, parseCheckArgs, parseDirection, DIRECTION_MAX_CHARS } from './help'

test('parseCheckArgs keeps whitelisted switches case-insensitively, deduped', () => {
  expect(parseCheckArgs('')).toEqual({ flags: [], rejected: [] })
  expect(parseCheckArgs('-strict -STRICT  -gate')).toEqual({ flags: ['-Strict', '-Gate'], rejected: [] })
  expect(parseCheckArgs('-Strict; rm -rf')).toEqual({ flags: [], rejected: ['-Strict;', 'rm', '-rf'] })
})

test('parseDirection trims to one safe line, null when empty', () => {
  expect(parseDirection('')).toBeNull()
  expect(parseDirection('  \n ')).toBeNull()
  expect(parseDirection('"Puzzle"  game\r\nfirst `release`')).toBe('Puzzle game first release')
  expect(parseDirection('x'.repeat(DIRECTION_MAX_CHARS + 50))?.length).toBe(DIRECTION_MAX_CHARS)
})

const cmd = (name: string, description: string, source: CommandEntry['source'] = 'plugin', plugin?: string): CommandEntry =>
  ({ name, description, source, plugin })

const LOADED: readonly CommandEntry[] = [
  cmd('hardware', 'Open/close the live hardware panel (CPU, RAM, GPU, disk)', 'plugin', 'hardware'),
  cmd('hive', 'Hive panel; stop, resume, dry', 'plugin', 'hive'),
  cmd('hub', 'Quotas + projects', 'plugin', 'armada'),
  cmd('init-memory', 'Set up memory', 'plugin'),
  cmd('cloudflare:wrangler', 'Wrangler', 'plugin', 'cloudflare'),
  cmd('clear', 'Clear conversation', 'builtin'),
  cmd('my-notes', 'User command', 'user'),
  cmd('approve-delete', '', 'plugin', 'blast-radius'),
]

test('modHelpItems lists other mods with their registered descriptions, sorted', () => {
  expect(modHelpItems(LOADED)).toEqual([
    { group: 'Mods', command: '/approve-delete', when: 'blast-radius', fill: '/approve-delete' },
    { group: 'Mods', command: '/hardware', when: 'Open/close the live hardware panel (CPU, RAM, GPU, disk)', fill: '/hardware' },
    { group: 'Mods', command: '/hive', when: 'Hive panel; stop, resume, dry', fill: '/hive' },
  ])
})

test('modHelpItems skips armada, namespaced plugin, builtin, user and mcp commands', () => {
  const names = modHelpItems(LOADED).map(i => i.command)
  for (const skipped of ['/hub', '/init-memory', '/cloudflare:wrangler', '/clear', '/my-notes']) expect(names).not.toContain(skipped)
  expect(modHelpItems([])).toEqual([])
})

test('helpItems keeps group order: Armada, Mods, Session', () => {
  const groups = helpItems(LOADED).map(i => i.group)
  expect(groups.indexOf('Mods')).toBeGreaterThan(groups.lastIndexOf('Armada'))
  expect(groups.lastIndexOf('Mods')).toBeLessThan(groups.indexOf('Session'))
})

test('an optional skill is listed only where it is loaded', () => {
  const optional = HELP_ITEMS.filter(i => i.isOptional)
  expect(optional.length).toBeGreaterThan(0)
  for (const item of optional) {
    const name = item.command.slice(1).split(' ')[0] ?? ''
    expect(helpItems(LOADED)).not.toContain(item)
    expect(helpItems([...LOADED, cmd(name, 'x', 'user')])).toContain(item)
  }
})

test('helpText lists the flow and groups; Mods only when a mod command is loaded', () => {
  const none = helpText(helpItems([]))
  expect(none.startsWith('**Daily flow:**')).toBe(true)
  expect(none).toContain('### Armada')
  expect(none).toContain('### Session')
  expect(none).toContain('`/check`')
  expect(none).not.toContain('### Mods')
  const withMods = helpText(helpItems(LOADED))
  expect(withMods).toContain('### Mods')
  expect(withMods).toContain('- `/hive` — Hive panel; stop, resume, dry')
})

test('no command takes the name of a skill the kit installs: the engine refuses it', () => {
  // "/tempo" refused: it is a skill of the kit; the version label and the timer went down with it
  const registered = HELP_ITEMS.filter(i => i.group === 'Armada').map(i => i.fill)
  expect(registered).not.toContain('/tempo')
  expect(registered).toContain('/brake')
})
