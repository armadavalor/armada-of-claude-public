import { expect, test } from 'claude-code/testing'

import {
  balanceOf, classify, idleRules, lessonStats, monthSpan, parseKontrolSummary, parseLessonEntries, parseYapma,
  pendingSpans, renderReport, shareOf, summaryLine, weekSpan,
} from './denetim'
import type { DenetimReport } from './denetim'

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime()
const NOW = at(2026, 10, 19)

const TOOLS = [{ id: 'kit', name: 'kit', root: 'C:/dev/armada-kit' }]
const PRODUCTS = [{ id: 'app', name: 'myapp', root: 'C:/dev/myapp' }]

const DERSLER = [
  '# Dersler',
  '<!-- Biçim:',
  '- YYYY-MM-DD | DERS | örnek',
  '-->',
  '- 2026-09-01 | DERS | migration dosyasını commit sonrası düzenleme, yeni migration yaz → CLAUDE.md',
  '- 2026-10-02 | YANLIŞ-SANDIK | "cache kalıcı sanıyorduk" | log ile anlaşıldı',
  '- 2026-10-20 | DERS | commit sonrası migration dosyasını düzenleme hatası tekrar oldu',
  '- 2026-10-21 | DERS | panel yenileme düğmesi iki kez basılınca çift istek gidiyor',
].join('\n')

const CLAUDE_MD = [
  '# Proje',
  '## YAPMA',
  '- <proje özel yasaklar>',
  '- Commit sonrası migration dosyasını düzenleme; yeni migration yaz.',
  '- Kapsam dışı dosya okuma/değiştirme; istenmeyen refactor.',
  '',
  '## Hafıza',
  '- bu madde YAPMA değil',
].join('\n')

test('weekSpan: ISO week key, Monday to Sunday, across the year edge', () => {
  expect(weekSpan(NOW)).toEqual({ kind: 'hafta', key: '2026-W43', from: '2026-10-19', to: '2026-10-25' })
  expect(weekSpan(at(2027, 1, 1)).key).toBe('2026-W53')
  expect(weekSpan(at(2027, 1, 4)).key).toBe('2027-W01')
})

test('monthSpan covers the calendar month', () => {
  expect(monthSpan(NOW)).toEqual({ kind: 'ay', key: '2026-10', from: '2026-10-01', to: '2026-10-31' })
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
  const entries = parseLessonEntries(DERSLER)
  expect(entries.length).toBe(4)
  expect(entries[0]).toEqual({
    date: '2026-09-01', text: 'migration dosyasını commit sonrası düzenleme, yeni migration yaz → CLAUDE.md', isPromoted: true,
  })
  expect(entries[1]?.isPromoted).toBe(false)
})

test('lessonStats counts new, repeated (overlap with an earlier lesson) and promoted', () => {
  const week = weekSpan(NOW)
  expect(lessonStats(parseLessonEntries(DERSLER), week)).toEqual({ newLessons: 2, repeats: 1, promoted: 1 })
  expect(lessonStats(parseLessonEntries(DERSLER), monthSpan(NOW))).toEqual({ newLessons: 3, repeats: 1, promoted: 1 })
  expect(lessonStats([], week)).toEqual({ newLessons: 0, repeats: 0, promoted: 0 })
})

test('parseYapma reads only the YAPMA section and drops the template placeholder', () => {
  expect(parseYapma(CLAUDE_MD)).toEqual([
    'Commit sonrası migration dosyasını düzenleme; yeni migration yaz.',
    'Kapsam dışı dosya okuma/değiştirme; istenmeyen refactor.',
  ])
  expect(parseYapma('# yok')).toEqual([])
})

test('idleRules: YAPMA items no lesson ever matched', () => {
  const lessons = parseLessonEntries(DERSLER).map(l => l.text)
  expect(idleRules(parseYapma(CLAUDE_MD), lessons)).toEqual(['Kapsam dışı dosya okuma/değiştirme; istenmeyen refactor.'])
})

test('classify: tool roots win, then product roots, else diğer', () => {
  expect(classify('C:\\dev\\armada-kit\\mods\\armada', TOOLS, PRODUCTS)).toBe('arac')
  expect(classify('C:/dev/myapp/web', TOOLS, PRODUCTS)).toBe('urun')
  expect(classify('', TOOLS, PRODUCTS)).toBe('diger')
  expect(classify('D:/baska', TOOLS, PRODUCTS)).toBe('diger')
})

test('balanceOf sums tokens and sessions per class; shareOf gives product/tool percent', () => {
  const b = balanceOf([
    { cwd: 'C:/dev/myapp', total: 600 },
    { cwd: 'C:/dev/myapp/api', total: 20 },
    { cwd: 'C:/dev/armada-kit', total: 380 },
    { cwd: 'D:/x', total: 999 },
  ], TOOLS, PRODUCTS)
  expect(b.urun).toEqual({ tokens: 620, sessions: 2 })
  expect(b.arac).toEqual({ tokens: 380, sessions: 1 })
  expect(b.diger).toEqual({ tokens: 999, sessions: 1 })
  expect(shareOf(b.urun.tokens, b.arac.tokens)).toEqual({ urun: 62, arac: 38 })
  expect(shareOf(0, 0)).toBeNull()
  expect(shareOf(1, 2)).toEqual({ urun: 33, arac: 67 })
})

test('parseKontrolSummary reads the Özet line, null without it', () => {
  expect(parseKontrolSummary('[UYARI] x\n[bilgi] y\nÖzet: 3 uyarı, 5 bilgi')).toEqual({ uyari: 3, bilgi: 5 })
  expect(parseKontrolSummary('çıktı yok')).toBeNull()
})

const REPORT: DenetimReport = {
  span: weekSpan(NOW),
  at: NOW,
  isFinal: false,
  arac: { tokens: 380, sessions: 1, commits: 4 },
  urun: { tokens: 620, sessions: 2, commits: 7 },
  diger: { tokens: 0, sessions: 0, commits: 0 },
  lessons: [{ name: 'myapp', newLessons: 2, repeats: 1, promoted: 1, rules: 2, idle: ['Kapsam dışı dosya okuma.'] }],
  upkeep: { uyari: 3, bilgi: 5, checked: 2, drift: 0, review: 1, arsivTotal: 6, arsivNew: 1 },
}

test('summaryLine is one quiet line; no spend falls back without a ratio', () => {
  expect(summaryLine(REPORT)).toBe('DENETİM hafta: ürün %62 · araç %38 · tekrar eden ders 1')
  const idle = { ...REPORT, urun: { ...REPORT.urun, tokens: 0 }, arac: { ...REPORT.arac, tokens: 0 } }
  expect(summaryLine(idle)).toBe('DENETİM hafta: harcama yok · tekrar eden ders 1')
})

test('renderReport writes the three sections as markdown', () => {
  const md = renderReport(REPORT)
  expect(md.startsWith('# DENETİM · hafta 2026-W43 (2026-10-19 → 2026-10-25)')).toBe(true)
  expect(md).toContain('ara rapor')
  expect(md).toContain('## Araç / ürün dengesi')
  expect(md).toContain('| ürün | 620 (%62) | 2 | 7 |')
  expect(md).toContain('## Kural etkinliği')
  expect(md).toContain('| myapp | 2 | 1 | 1 | 2 | 1 |')
  expect(md).toContain('- **myapp**: Kapsam dışı dosya okuma.')
  expect(md).toContain('## Bakım yükü')
  expect(md).toContain('hafıza kontrol: 3 uyarı, 5 bilgi (2 repo)')
  expect(md).toContain('kit drift: 0 dosya, 1 inceleme')
  expect(md).toContain('arşiv: toplam 6, bu dönem yeni 1')
  expect(renderReport({ ...REPORT, isFinal: true, upkeep: { ...REPORT.upkeep, drift: null, review: null } }))
    .toContain('kit drift: okunamadı')
})
