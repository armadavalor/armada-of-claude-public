import { expect, test } from 'claude-code/testing'

import type { CommandEntry } from './help'
import { helpItems, helpText, modHelpItems, parseKontrolArgs, parseYon, YON_MAX_CHARS } from './help'

test('parseKontrolArgs keeps whitelisted switches case-insensitively, deduped', () => {
  expect(parseKontrolArgs('')).toEqual({ flags: [], rejected: [] })
  expect(parseKontrolArgs('-strict -STRICT  -kapi')).toEqual({ flags: ['-Strict', '-Kapi'], rejected: [] })
  expect(parseKontrolArgs('-Strict; rm -rf')).toEqual({ flags: [], rejected: ['-Strict;', 'rm', '-rf'] })
})

test('parseYon trims to one safe line, null when empty', () => {
  expect(parseYon('')).toBeNull()
  expect(parseYon('  \n ')).toBeNull()
  expect(parseYon('"Bulmaca"  oyunu\r\nilk `sürüm`')).toBe('Bulmaca oyunu ilk sürüm')
  expect(parseYon('x'.repeat(YON_MAX_CHARS + 50))?.length).toBe(YON_MAX_CHARS)
})

const cmd = (name: string, description: string, source: CommandEntry['source'] = 'plugin', plugin?: string): CommandEntry =>
  ({ name, description, source, plugin })

const LOADED: readonly CommandEntry[] = [
  cmd('donanim', 'Canlı donanım panelini aç/kapat (CPU, RAM, GPU, disk)', 'plugin', 'donanim'),
  cmd('kovan', 'Kovan paneli; dur, devam, kuru', 'plugin', 'kovan'),
  cmd('hub', 'Kotalar + projeler', 'plugin', 'armada'),
  cmd('kur', 'Hafıza kur', 'plugin'),
  cmd('cloudflare:wrangler', 'Wrangler', 'plugin', 'cloudflare'),
  cmd('clear', 'Clear conversation', 'builtin'),
  cmd('notlarim', 'Kullanıcı komutu', 'user'),
  cmd('silme-onay', '', 'plugin', 'blast-radius'),
]

test('modHelpItems lists other mods with their registered descriptions, sorted', () => {
  expect(modHelpItems(LOADED)).toEqual([
    { group: 'Modlar', command: '/donanim', when: 'Canlı donanım panelini aç/kapat (CPU, RAM, GPU, disk)', fill: '/donanim' },
    { group: 'Modlar', command: '/kovan', when: 'Kovan paneli; dur, devam, kuru', fill: '/kovan' },
    { group: 'Modlar', command: '/silme-onay', when: 'blast-radius', fill: '/silme-onay' },
  ])
})

test('modHelpItems skips armada, namespaced plugin, builtin, user and mcp commands', () => {
  const names = modHelpItems(LOADED).map(i => i.command)
  for (const skipped of ['/hub', '/kur', '/cloudflare:wrangler', '/clear', '/notlarim']) expect(names).not.toContain(skipped)
  expect(modHelpItems([])).toEqual([])
})

test('helpItems keeps group order: Armada, Modlar, Oturum', () => {
  const groups = helpItems(LOADED).map(i => i.group)
  expect(groups.indexOf('Modlar')).toBeGreaterThan(groups.lastIndexOf('Armada'))
  expect(groups.lastIndexOf('Modlar')).toBeLessThan(groups.indexOf('Oturum'))
})

test('helpText lists the flow and groups; Modlar only when a mod command is loaded', () => {
  const none = helpText(helpItems([]))
  expect(none.startsWith('**Günlük akış:**')).toBe(true)
  expect(none).toContain('### Armada')
  expect(none).toContain('### Oturum')
  expect(none).toContain('`/kontrol`')
  expect(none).not.toContain('### Modlar')
  const withMods = helpText(helpItems(LOADED))
  expect(withMods).toContain('### Modlar')
  expect(withMods).toContain('- `/kovan` — Kovan paneli; dur, devam, kuru')
})
