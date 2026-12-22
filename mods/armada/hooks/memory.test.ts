import { expect, test } from 'claude-code/testing'

import {
  AUTO_KEEP,
  HANDOFF_SYSTEM,
  MEMORY_CAP,
  appendAutoBlock,
  buildMemoryContext,
  GITHUB_SLUG,
  expiringItems,
  isCommandText,
  isEmptyHandoff,
  parseCanonical,
  parseDecisions,
  parseHandoffMeta,
  parseIssues,
  redact,
  renderHandoffDoc,
  stamp,
  stripAutoBlock,
  substantiveMessages,
  renderAutoBlock,
  withAutoBlock,
} from './memory'

const DAY = 86_400_000
const NOW = new Date(2026, 9, 14, 12, 0).getTime()

const DECISIONS = [
  '# Decisions',
  '<!-- | D-999 | 2020-01-01 | ACTIVE | a row in a comment does not count | - | -->',
  '| No | Date | Status | Decision | Replaces | Source |',
  '|---|---|---|---|---|---|',
  '| D-001 | 2026-09-01 | ACTIVE | Logo: blue bird | - | #12 |',
  '| D-002 | 2026-09-02 | Active | Database: Postgres | - | |',
  '| D-003 | 2026-09-03 | SUPERSEDED | Redis cache | - | |',
  '| D-004 | 2026-10-01 | ACTIVE | Logo: orange letter | D-001 | #40 |',
].join('\n')

test('parseDecisions keeps ACTIVE rows and drops superseded ones', () => {
  const d = parseDecisions(DECISIONS)
  expect(d.active.map(r => r.id)).toEqual(['D-002', 'D-004'])
  expect(d.hasStatus).toBe(true)
  expect(d.total).toBe(4)
})

test('parseDecisions falls back to all rows when the table has no status column', () => {
  const md = '| Date | Decision | Note |\n|---|---|---|\n| 2026-05-01 | Next.js | for SSR |\n| 2026-06-01 | Tailwind | - |\n'
  const d = parseDecisions(md)
  expect(d.hasStatus).toBe(false)
  expect(d.active.map(r => r.text)).toEqual(['Next.js — for SSR', 'Tailwind'])
})

test('parseCanonical + expiringItems read CANONICAL.md', () => {
  const md = [
    '| Asset | Valid path | Note |',
    '|---|---|---|',
    '| Logo | design/brand/logo.svg | v3 |',
    '| Color | - | none yet |',
    '',
    '## Expiring',
    `- 2026-10-20 | domain name renewal | registrar`,
    `- 2027-06-01 | SSL | automatic`,
  ].join('\n')
  expect(parseCanonical(md)).toEqual([{ asset: 'Logo', path: 'design/brand/logo.svg', note: 'v3' }])
  const soon = expiringItems(md, NOW)
  expect(soon.length).toBe(1)
  expect(soon[0]?.daysLeft).toBe(6)
})

test('handoff header round-trips through renderHandoffDoc / parseHandoffMeta', () => {
  const doc = renderHandoffDoc({
    at: NOW,
    author: 'haiku',
    summary: '## Direction\nGame loop\n## Now\n- inventory',
    git: { head: 'abc1234', log: ['abc1234 feat: inventory'], dirty: 2, diffStat: '2 files changed' },
  })
  expect(parseHandoffMeta(doc)).toEqual({ date: stamp(NOW), author: 'haiku', commit: 'abc1234' })
  expect(doc.includes('2 changed files')).toBe(true)
})

test('renderAutoBlock quotes only the last requests, redacted', () => {
  const block = renderAutoBlock({ at: NOW, reason: 'end', prompts: ['a', 'b', 'c', 'token: abc123def'], head: 'h2', dirty: 1 })
  expect(block.startsWith('<!-- auto:start -->')).toBe(true)
  expect(block.includes('"a"')).toBe(false)
  expect(block.includes('abc123def')).toBe(false)
  expect(block.includes('h2 · 1 changed file')).toBe(true)
})

test('stripAutoBlock removes a block older kits wrote into HANDOFF.md', () => {
  const legacy = `# Handoff note
## Direction
X

${renderAutoBlock({ at: NOW, reason: 'end', prompts: ['hidden request'], head: 'h', dirty: 0 })}`
  const clean = stripAutoBlock(legacy)
  expect(clean).toBe('# Handoff note\n## Direction\nX\n')
  expect(clean.includes('auto:start')).toBe(false)
})

test('withAutoBlock shows the sidecar unless /handoff is newer', () => {
  const auto = renderAutoBlock({ at: NOW, reason: 'end', prompts: ['request'], head: 'h', dirty: 0 })
  const handoffAt = (at: number) => `<!-- handoff: ${stamp(at)} | by: haiku | commit: abc -->
# Handoff note
## Now
Y
`
  expect(withAutoBlock(handoffAt(NOW - DAY), auto)?.includes('"request"')).toBe(true)
  expect(withAutoBlock(handoffAt(NOW + 60_000), auto)?.includes('"request"')).toBe(false)
  expect(withAutoBlock('# Handoff note\n', null)).toBe('# Handoff note\n')
  expect(withAutoBlock(null, auto)).toBe(auto)
  expect(withAutoBlock('# Handoff note\n', 'junk')).toBe('# Handoff note\n')
})

test('redact hides key-like strings', () => {
  expect(redact('token: abc123def')).toBe('‹redacted›')
  expect(redact('key sk-ant-abcdefghijk is here').includes('sk-ant')).toBe(false)
  expect(redact('plain sentence, file src/a.ts')).toBe('plain sentence, file src/a.ts')
})

test('buildMemoryContext: fresh handoff, active decisions only, empty sections dropped', () => {
  const handoff = `<!-- handoff: ${stamp(NOW - DAY)} | by: haiku | commit: abc -->\n# Handoff note\n## Direction\nDigging game\n## Unfinished\n—\n## Next step\n- inventory UI`
  const text = buildMemoryContext({ now: NOW, handoff, commitsSinceHandoff: 2, decisions: DECISIONS, canonical: null, issues: [{ number: 7, title: 'Saving is broken' }] }) ?? ''
  expect(text.includes('Digging game')).toBe(true)
  expect(text.includes('Unfinished')).toBe(false)
  expect(text.includes('⚠ Handoff is stale')).toBe(false)
  expect(text.includes('D-004 2026-10-01: Logo: orange letter')).toBe(true)
  expect(text.includes('blue bird')).toBe(false)
  expect(text.includes('Redis')).toBe(false)
  expect(text.includes('#7 Saving is broken')).toBe(true)
})

test('buildMemoryContext warns on stale handoff and returns null when nothing exists', () => {
  const handoff = `<!-- handoff: ${stamp(NOW - 20 * DAY)} | by: haiku | commit: abc -->\n## Now\n- old work`
  const text = buildMemoryContext({ now: NOW, handoff, commitsSinceHandoff: 30, decisions: null, canonical: null, issues: [] }) ?? ''
  expect(text.includes('⚠ Handoff is stale (20 days, 30 commits)')).toBe(true)
  expect(buildMemoryContext({ now: NOW, handoff: null, commitsSinceHandoff: null, decisions: null, canonical: null, issues: [] })).toBe(null)
})

test('parseIssues + GITHUB_SLUG tolerate junk', () => {
  expect(parseIssues('[{"number":3,"title":"A"},{"number":"x"},null]')).toEqual([{ number: 3, title: 'A' }])
  expect(parseIssues('not json')).toEqual([])
  expect(parseIssues('')).toEqual([])
  expect(GITHUB_SLUG.exec('git@github.com:acme/game.git')?.[1]).toBe('acme/game')
  expect(GITHUB_SLUG.exec('https://github.com/acme/web')?.[1]).toBe('acme/web')
})

test('isEmptyHandoff accepts the EMPTY sentinel in any case, with trailing dots', () => {
  expect(isEmptyHandoff('EMPTY')).toBe(true)
  expect(isEmptyHandoff('  empty.\n')).toBe(true)
  expect(isEmptyHandoff('## Status\nEMPTY it is not')).toBe(false)
  expect(isEmptyHandoff('')).toBe(false)
})

test('isCommandText spots slash commands and their echoed output', () => {
  expect(isCommandText('/hub')).toBe(true)
  expect(isCommandText('<command-name>/handoff</command-name>')).toBe(true)
  expect(isCommandText('<local-command-stdout>ok</local-command-stdout>')).toBe(true)
  expect(isCommandText('fix the login flow')).toBe(false)
})

test('substantiveMessages drops empty and command-only messages', () => {
  const msgs = [
    { role: 'user' as const, text: '/hub' },
    { role: 'assistant' as const, text: '' },
    { role: 'user' as const, text: 'write the tests' },
    { role: 'assistant' as const, text: 'written' },
  ]
  expect(substantiveMessages(msgs).map(m => m.text)).toEqual(['write the tests', 'written'])
  expect(substantiveMessages(msgs.slice(0, 2))).toEqual([])
})

const manyDecisions = (n: number) =>
  ['| No | Date | Status | Decision |', '|---|---|---|---|',
    ...Array.from({ length: n }, (_, i) => `| D-${100 + i} | 2026-09-01 | ACTIVE | ${'long decision text '.repeat(12)}${i} |`)].join('\n')

test('decisions: header counts active rows; more than the limit points at the file', () => {
  const text = buildMemoryContext({ now: NOW, handoff: null, commitsSinceHandoff: null, decisions: manyDecisions(20), canonical: null, issues: [] }) ?? ''
  expect(text.includes('### Active decisions (20)')).toBe(true)
  expect(text.includes('5 more active decisions, read the file: docs/DECISIONS.md')).toBe(true)
  const few = buildMemoryContext({ now: NOW, handoff: null, commitsSinceHandoff: null, decisions: DECISIONS, canonical: null, issues: [] }) ?? ''
  expect(few.includes('### Active decisions (2)')).toBe(true)
  expect(few.includes('more active')).toBe(false)
})

test('the memory cap never cuts the canonical paths or expiry warnings', () => {
  const handoff = `<!-- handoff: ${stamp(NOW - DAY)} | by: haiku | commit: abc -->\n## Now\n${'handoff line '.repeat(400)}`
  const canonical = ['| Asset | Valid path | Note |', '|---|---|---|', '| Logo | design/brand/logo.svg | v3 |', '', '## Expiring', '- 2026-10-20 | domain name renewal | registrar'].join('\n')
  const issues = Array.from({ length: 10 }, (_, i) => ({ number: i, title: 'long issue title '.repeat(8) }))
  const text = buildMemoryContext({ now: NOW, handoff, commitsSinceHandoff: 0, decisions: manyDecisions(20), canonical, issues }) ?? ''
  expect(text.length <= MEMORY_CAP).toBe(true)
  expect(text.includes('- Logo: design/brand/logo.svg (v3)')).toBe(true)
  expect(text.includes('⚠ Expiring: 2026-10-20 domain name renewal')).toBe(true)
})

test('appendAutoBlock keeps the last blocks and replaces the same session', () => {
  const block = (s: string, i: number) => renderAutoBlock({ at: NOW + i * 60_000, reason: 'end', prompts: [`request ${i}`], head: 'h', dirty: 0, session: s })
  let file: string | null = null
  for (let i = 0; i < 5; i += 1) file = appendAutoBlock(file, block(`s${i}`, i), `s${i}`)
  expect((file ?? '').match(/auto:start/g)?.length).toBe(AUTO_KEEP)
  expect(file?.includes('"request 0"')).toBe(false)
  expect(file?.includes('"request 4"')).toBe(true)
  file = appendAutoBlock(file, block('s4', 9), 's4')
  expect((file ?? '').match(/session: s4/g)?.length).toBe(1)
  expect(file?.includes('"request 9"')).toBe(true)
  expect(file?.includes('"request 2"')).toBe(true)
  // Session start shows every block newer than the curated handoff.
  expect(withAutoBlock(null, file)?.match(/auto:start/g)?.length).toBe(AUTO_KEEP)
})

test('HANDOFF_SYSTEM asks for the open child sessions heading', () => {
  expect(HANDOFF_SYSTEM.includes('Open child sessions (id, task, status)')).toBe(true)
})
