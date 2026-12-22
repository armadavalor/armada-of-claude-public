import { expect, test } from 'claude-code/testing'

import {
  balanceOf, classify, idleRules, lessonStats, monthSpan, parseCheckSummary, parseLessonEntries, parseDonts,
  pendingSpans, renderReport, shareOf, summaryLine, weekSpan,
} from './audit'
import type { AuditReport } from './audit'

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime()
const NOW = at(2026, 10, 19)

const TOOLS = [{ id: 'kit', name: 'kit', root: 'C:/dev/armada-kit' }]
const PRODUCTS = [{ id: 'app', name: 'myapp', root: 'C:/dev/myapp' }]

const LESSONS = [
  '# Lessons',
  '<!-- Format:',
  '- YYYY-MM-DD | LESSON | example',
  '-->',
  '- 2026-09-01 | LESSON | do not edit a migration file after the commit, write a new migration → CLAUDE.md',
  '- 2026-10-02 | WRONG-ASSUMPTION | "we thought the cache was permanent" | the log showed it',
  '- 2026-10-20 | LESSON | edited a migration file after the commit again',
  '- 2026-10-21 | LESSON | pressing the panel refresh button twice sends two requests',
].join('\n')

const CLAUDE_MD = [
  '# Project',
  "## Don't",
  '- <project-specific bans>',
  '- Do not edit a migration file after the commit; write a new migration.',
  '- Do not read or change files out of scope; no unrequested refactoring.',
  '',
  '## Memory',
  "- this item is not a Don't",
].join('\n')

test('weekSpan: ISO week key, Monday to Sunday, across the year edge', () => {
  expect(weekSpan(NOW)).toEqual({ kind: 'week', key: '2026-W43', from: '2026-10-19', to: '2026-10-25' })
  expect(weekSpan(at(2027, 1, 1)).key).toBe('2026-W53')
  expect(weekSpan(at(2027, 1, 4)).key).toBe('2027-W01')
})

test('monthSpan covers the calendar month', () => {
  expect(monthSpan(NOW)).toEqual({ kind: 'month', key: '2026-10', from: '2026-10-01', to: '2026-10-31' })
  expect(monthSpan(at(2026, 2, 3)).to).toBe('2026-02-28')
})

test('pendingSpans: current week+month once a day, previous ones until they are final', () => {
  const keys = (last: string | null, finals: string[]) => pendingSpans(NOW, last, new Set(finals)).map(s => s.key)
  expect(keys(null, [])).toEqual(['2026-W43', '2026-10', '2026-W42', '2026-09'])
  expect(keys(null, ['2026-W42', '2026-09'])).toEqual(['2026-W43', '2026-10'])
  expect(keys('2026-10-19', ['2026-W42', '2026-09'])).toEqual([])
  expect(keys('2026-10-19', [])).toEqual(['2026-W42', '2026-09'])
})

test('parseLessonEntries skips comment examples and marks promoted lessons', () => {
  const entries = parseLessonEntries(LESSONS)
  expect(entries.length).toBe(4)
  expect(entries[0]).toEqual({
    date: '2026-09-01', text: 'do not edit a migration file after the commit, write a new migration → CLAUDE.md', isPromoted: true,
  })
  expect(entries[1]?.isPromoted).toBe(false)
})

test('lessonStats counts new, repeated (overlap with an earlier lesson) and promoted', () => {
  const week = weekSpan(NOW)
  expect(lessonStats(parseLessonEntries(LESSONS), week)).toEqual({ newLessons: 2, repeats: 1, promoted: 1 })
  expect(lessonStats(parseLessonEntries(LESSONS), monthSpan(NOW))).toEqual({ newLessons: 3, repeats: 1, promoted: 1 })
  expect(lessonStats([], week)).toEqual({ newLessons: 0, repeats: 0, promoted: 0 })
})

test("parseDonts reads only the Don't section and drops the template placeholder", () => {
  expect(parseDonts(CLAUDE_MD)).toEqual([
    'Do not edit a migration file after the commit; write a new migration.',
    'Do not read or change files out of scope; no unrequested refactoring.',
  ])
  expect(parseDonts('# none')).toEqual([])
})

test("idleRules: Don't items no lesson ever matched", () => {
  const lessons = parseLessonEntries(LESSONS).map(l => l.text)
  expect(idleRules(parseDonts(CLAUDE_MD), lessons)).toEqual(['Do not read or change files out of scope; no unrequested refactoring.'])
})

test('classify: tool roots win, then product roots, else other', () => {
  expect(classify('C:\\dev\\armada-kit\\mods\\armada', TOOLS, PRODUCTS)).toBe('tool')
  expect(classify('C:/dev/myapp/web', TOOLS, PRODUCTS)).toBe('product')
  expect(classify('', TOOLS, PRODUCTS)).toBe('other')
  expect(classify('D:/elsewhere', TOOLS, PRODUCTS)).toBe('other')
})

test('balanceOf sums tokens and sessions per class; shareOf gives product/tool percent', () => {
  const b = balanceOf([
    { cwd: 'C:/dev/myapp', total: 600 },
    { cwd: 'C:/dev/myapp/api', total: 20 },
    { cwd: 'C:/dev/armada-kit', total: 380 },
    { cwd: 'D:/x', total: 999 },
  ], TOOLS, PRODUCTS)
  expect(b.product).toEqual({ tokens: 620, sessions: 2 })
  expect(b.tool).toEqual({ tokens: 380, sessions: 1 })
  expect(b.other).toEqual({ tokens: 999, sessions: 1 })
  expect(shareOf(b.product.tokens, b.tool.tokens)).toEqual({ product: 62, tool: 38 })
  expect(shareOf(0, 0)).toBeNull()
  expect(shareOf(1, 2)).toEqual({ product: 33, tool: 67 })
})

test('parseCheckSummary reads the Summary line, null without it', () => {
  expect(parseCheckSummary('  [WARN] x\n  [info] y\nSummary: 3 warnings, 5 info')).toEqual({ warnings: 3, info: 5 })
  expect(parseCheckSummary('no output')).toBeNull()
})

const REPORT: AuditReport = {
  span: weekSpan(NOW),
  at: NOW,
  isFinal: false,
  tool: { tokens: 380, sessions: 1, commits: 4 },
  product: { tokens: 620, sessions: 2, commits: 7 },
  other: { tokens: 0, sessions: 0, commits: 0 },
  lessons: [{ name: 'myapp', newLessons: 2, repeats: 1, promoted: 1, rules: 2, idle: ['Do not read files out of scope.'] }],
  upkeep: { warnings: 3, info: 5, checked: 2, drift: 0, review: 1, archiveTotal: 6, archiveNew: 1 },
}

test('summaryLine is one quiet line; no spend falls back without a ratio', () => {
  expect(summaryLine(REPORT)).toBe('AUDIT week: product 62% · tool 38% · repeated lessons 1')
  const idle = { ...REPORT, product: { ...REPORT.product, tokens: 0 }, tool: { ...REPORT.tool, tokens: 0 } }
  expect(summaryLine(idle)).toBe('AUDIT week: no spend · repeated lessons 1')
})

test('renderReport writes the three sections as markdown', () => {
  const md = renderReport(REPORT)
  expect(md.startsWith('# AUDIT · week 2026-W43 (2026-10-19 → 2026-10-25)')).toBe(true)
  expect(md).toContain('interim report')
  expect(md).toContain('## Tool / product balance')
  expect(md).toContain('| product | 620 (62%) | 2 | 7 |')
  expect(md).toContain('## Rule effect')
  expect(md).toContain('| myapp | 2 | 1 | 1 | 2 | 1 |')
  expect(md).toContain('- **myapp**: Do not read files out of scope.')
  expect(md).toContain('## Upkeep')
  expect(md).toContain('memory check: 3 warnings, 5 info (2 repos)')
  expect(md).toContain('kit drift: 0 files, 1 to review')
  expect(md).toContain('archive: 6 in total, 1 new in this period')
  expect(renderReport({ ...REPORT, isFinal: true, upkeep: { ...REPORT.upkeep, drift: null, review: null } }))
    .toContain('kit drift: unreadable')
})
