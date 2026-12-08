import { expect, test } from 'claude-code/testing'

import {
  AUTO_KEEP,
  DEVIR_SYSTEM,
  MEMORY_CAP,
  appendAutoBlock,
  buildMemoryContext,
  GITHUB_SLUG,
  expiringItems,
  isCommandText,
  isEmptyDevir,
  parseCanonical,
  parseDecisions,
  parseDevirMeta,
  parseIssues,
  redact,
  renderDevirDoc,
  stamp,
  stripAutoBlock,
  substantiveMessages,
  renderAutoBlock,
  withAutoBlock,
} from './memory'

const DAY = 86_400_000
const NOW = new Date(2026, 9, 14, 12, 0).getTime()

const KARARLAR = [
  '# Kararlar',
  '<!-- | K-999 | 2020-01-01 | AKTİF | yorumdaki satır sayılmaz | - | -->',
  '| No | Tarih | Durum | Karar | Yerine | Kaynak |',
  '|---|---|---|---|---|---|',
  '| K-001 | 2026-09-01 | AKTİF | Logo: mavi kuş | - | #12 |',
  '| K-002 | 2026-09-02 | Aktif | Veritabanı: Postgres | - | |',
  '| K-003 | 2026-09-03 | GEÇERSİZ | Redis cache | - | |',
  '| K-004 | 2026-10-01 | AKTİF | Logo: turuncu harf | K-001 | #40 |',
].join('\n')

test('parseDecisions keeps AKTIF rows and drops superseded ones', () => {
  const d = parseDecisions(KARARLAR)
  expect(d.active.map(r => r.id)).toEqual(['K-002', 'K-004'])
  expect(d.hasStatus).toBe(true)
  expect(d.total).toBe(4)
})

test('parseDecisions falls back to all rows when the table has no status column', () => {
  const md = '| Tarih | Karar | Not |\n|---|---|---|\n| 2026-05-01 | Next.js | SSR için |\n| 2026-06-01 | Tailwind | - |\n'
  const d = parseDecisions(md)
  expect(d.hasStatus).toBe(false)
  expect(d.active.map(r => r.text)).toEqual(['Next.js — SSR için', 'Tailwind'])
})

test('parseCanonical + expiringItems read KANONIK.md', () => {
  const md = [
    '| Varlık | Geçerli yol | Not |',
    '|---|---|---|',
    '| Logo | design/brand/logo.svg | v3 |',
    '| Renk | - | henüz yok |',
    '',
    '## Süreli',
    `- 2026-10-20 | alan adı yenileme | registrar`,
    `- 2027-06-01 | SSL | otomatik`,
  ].join('\n')
  expect(parseCanonical(md)).toEqual([{ asset: 'Logo', path: 'design/brand/logo.svg', note: 'v3' }])
  const soon = expiringItems(md, NOW)
  expect(soon.length).toBe(1)
  expect(soon[0]?.daysLeft).toBe(6)
})

test('devir header round-trips through renderDevirDoc / parseDevirMeta', () => {
  const doc = renderDevirDoc({
    at: NOW,
    author: 'haiku',
    summary: '## Yön\nOyun döngüsü\n## Şu an\n- envanter',
    git: { head: 'abc1234', log: ['abc1234 feat: envanter'], dirty: 2, diffStat: '2 files changed' },
  })
  expect(parseDevirMeta(doc)).toEqual({ date: stamp(NOW), author: 'haiku', commit: 'abc1234' })
  expect(doc.includes('2 değişik dosya')).toBe(true)
})

test('renderAutoBlock quotes only the last requests, redacted', () => {
  const block = renderAutoBlock({ at: NOW, reason: 'son', prompts: ['a', 'b', 'c', 'token: abc123def'], head: 'h2', dirty: 1 })
  expect(block.startsWith('<!-- oto:başla -->')).toBe(true)
  expect(block.includes('"a"')).toBe(false)
  expect(block.includes('abc123def')).toBe(false)
  expect(block.includes('h2 · 1 değişik dosya')).toBe(true)
})

test('stripAutoBlock removes a block older kits wrote into DEVIR.md', () => {
  const legacy = `# Devir notu
## Yön
X

${renderAutoBlock({ at: NOW, reason: 'son', prompts: ['gizli istek'], head: 'h', dirty: 0 })}`
  const clean = stripAutoBlock(legacy)
  expect(clean).toBe('# Devir notu\n## Yön\nX\n')
  expect(clean.includes('oto:başla')).toBe(false)
})

test('withAutoBlock shows the sidecar unless /devir is newer', () => {
  const auto = renderAutoBlock({ at: NOW, reason: 'son', prompts: ['istek'], head: 'h', dirty: 0 })
  const devirAt = (at: number) => `<!-- devir: ${stamp(at)} | yazan: haiku | commit: abc -->
# Devir notu
## Şu an
Y
`
  expect(withAutoBlock(devirAt(NOW - DAY), auto)?.includes('"istek"')).toBe(true)
  expect(withAutoBlock(devirAt(NOW + 60_000), auto)?.includes('"istek"')).toBe(false)
  expect(withAutoBlock('# Devir notu\n', null)).toBe('# Devir notu\n')
  expect(withAutoBlock(null, auto)).toBe(auto)
  expect(withAutoBlock('# Devir notu\n', 'çöp')).toBe('# Devir notu\n')
})

test('redact hides key-like strings', () => {
  expect(redact('token: abc123def')).toBe('‹gizli›')
  expect(redact('anahtar sk-ant-abcdefghijk burada').includes('sk-ant')).toBe(false)
  expect(redact('normal cümle, dosya src/a.ts')).toBe('normal cümle, dosya src/a.ts')
})

test('buildMemoryContext: fresh devir, active decisions only, empty sections dropped', () => {
  const devir = `<!-- devir: ${stamp(NOW - DAY)} | yazan: haiku | commit: abc -->\n# Devir notu\n## Yön\nKazı oyunu\n## Yarım kalan\n—\n## Sıradaki adım\n- envanter UI`
  const text = buildMemoryContext({ now: NOW, devir, commitsSinceDevir: 2, kararlar: KARARLAR, kanonik: null, issues: [{ number: 7, title: 'Kaydetme bozuk' }] }) ?? ''
  expect(text.includes('Kazı oyunu')).toBe(true)
  expect(text.includes('Yarım kalan')).toBe(false)
  expect(text.includes('⚠ Devir eski')).toBe(false)
  expect(text.includes('K-004 2026-10-01: Logo: turuncu harf')).toBe(true)
  expect(text.includes('mavi kuş')).toBe(false)
  expect(text.includes('Redis')).toBe(false)
  expect(text.includes('#7 Kaydetme bozuk')).toBe(true)
})

test('buildMemoryContext warns on stale devir and returns null when nothing exists', () => {
  const devir = `<!-- devir: ${stamp(NOW - 20 * DAY)} | yazan: haiku | commit: abc -->\n## Şu an\n- eski iş`
  const text = buildMemoryContext({ now: NOW, devir, commitsSinceDevir: 30, kararlar: null, kanonik: null, issues: [] }) ?? ''
  expect(text.includes('⚠ Devir eski (20 gün, 30 commit)')).toBe(true)
  expect(buildMemoryContext({ now: NOW, devir: null, commitsSinceDevir: null, kararlar: null, kanonik: null, issues: [] })).toBe(null)
})

test('parseIssues + GITHUB_SLUG tolerate junk', () => {
  expect(parseIssues('[{"number":3,"title":"A"},{"number":"x"},null]')).toEqual([{ number: 3, title: 'A' }])
  expect(parseIssues('not json')).toEqual([])
  expect(parseIssues('')).toEqual([])
  expect(GITHUB_SLUG.exec('git@github.com:acme/game.git')?.[1]).toBe('acme/game')
  expect(GITHUB_SLUG.exec('https://github.com/acme/web')?.[1]).toBe('acme/web')
})

test('isEmptyDevir accepts the BOŞ sentinel in any case, with trailing dots', () => {
  expect(isEmptyDevir('BOŞ')).toBe(true)
  expect(isEmptyDevir('  boş.\n')).toBe(true)
  expect(isEmptyDevir('## Durum\nBOŞ değil')).toBe(false)
  expect(isEmptyDevir('')).toBe(false)
})

test('isCommandText spots slash commands and their echoed output', () => {
  expect(isCommandText('/hub')).toBe(true)
  expect(isCommandText('<command-name>/devir</command-name>')).toBe(true)
  expect(isCommandText('<local-command-stdout>ok</local-command-stdout>')).toBe(true)
  expect(isCommandText('login akışını düzelt')).toBe(false)
})

test('substantiveMessages drops empty and command-only messages', () => {
  const msgs = [
    { role: 'user' as const, text: '/hub' },
    { role: 'assistant' as const, text: '' },
    { role: 'user' as const, text: 'testleri yaz' },
    { role: 'assistant' as const, text: 'yazdım' },
  ]
  expect(substantiveMessages(msgs).map(m => m.text)).toEqual(['testleri yaz', 'yazdım'])
  expect(substantiveMessages(msgs.slice(0, 2))).toEqual([])
})

const manyDecisions = (n: number) =>
  ['| No | Tarih | Durum | Karar |', '|---|---|---|---|',
    ...Array.from({ length: n }, (_, i) => `| K-${100 + i} | 2026-09-01 | AKTİF | ${'uzun karar metni '.repeat(12)}${i} |`)].join('\n')

test('decisions: header counts active rows; more than the limit points at the file', () => {
  const text = buildMemoryContext({ now: NOW, devir: null, commitsSinceDevir: null, kararlar: manyDecisions(20), kanonik: null, issues: [] }) ?? ''
  expect(text.includes('### Aktif kararlar (20)')).toBe(true)
  expect(text.includes('5 aktif karar daha var, dosyayı oku: docs/KARARLAR.md')).toBe(true)
  const few = buildMemoryContext({ now: NOW, devir: null, commitsSinceDevir: null, kararlar: KARARLAR, kanonik: null, issues: [] }) ?? ''
  expect(few.includes('### Aktif kararlar (2)')).toBe(true)
  expect(few.includes('daha var')).toBe(false)
})

test('the memory cap never cuts the canonical paths or expiry warnings', () => {
  const devir = `<!-- devir: ${stamp(NOW - DAY)} | yazan: haiku | commit: abc -->\n## Şu an\n${'devir satırı '.repeat(400)}`
  const kanonik = ['| Varlık | Geçerli yol | Not |', '|---|---|---|', '| Logo | design/brand/logo.svg | v3 |', '', '## Süreli', '- 2026-10-20 | alan adı yenileme | registrar'].join('\n')
  const issues = Array.from({ length: 10 }, (_, i) => ({ number: i, title: 'uzun issue başlığı '.repeat(8) }))
  const text = buildMemoryContext({ now: NOW, devir, commitsSinceDevir: 0, kararlar: manyDecisions(20), kanonik, issues }) ?? ''
  expect(text.length <= MEMORY_CAP).toBe(true)
  expect(text.includes('- Logo: design/brand/logo.svg (v3)')).toBe(true)
  expect(text.includes('⚠ Süreli: 2026-10-20 alan adı yenileme')).toBe(true)
})

test('appendAutoBlock keeps the last blocks and replaces the same session', () => {
  const block = (s: string, i: number) => renderAutoBlock({ at: NOW + i * 60_000, reason: 'son', prompts: [`istek ${i}`], head: 'h', dirty: 0, session: s })
  let file: string | null = null
  for (let i = 0; i < 5; i += 1) file = appendAutoBlock(file, block(`s${i}`, i), `s${i}`)
  expect((file ?? '').match(/oto:başla/g)?.length).toBe(AUTO_KEEP)
  expect(file?.includes('"istek 0"')).toBe(false)
  expect(file?.includes('"istek 4"')).toBe(true)
  file = appendAutoBlock(file, block('s4', 9), 's4')
  expect((file ?? '').match(/oturum: s4/g)?.length).toBe(1)
  expect(file?.includes('"istek 9"')).toBe(true)
  expect(file?.includes('"istek 2"')).toBe(true)
  // Session start shows every block newer than the curated devir.
  expect(withAutoBlock(null, file)?.match(/oto:başla/g)?.length).toBe(AUTO_KEEP)
})

test('DEVIR_SYSTEM asks for the open child sessions heading', () => {
  expect(DEVIR_SYSTEM.includes('Açık çocuklar (id, iş, durum)')).toBe(true)
})
