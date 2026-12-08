import { expect, test } from 'claude-code/testing'

import { findDuplicate, isCorrection, lessonLine, mainWorktree, parseLessons, singleLine, tokenOverlap } from './reflectLib'

test('isCorrection: düzeltme ifadeleri', () => {
  const samples = [
    'Hayır, öyle yapma', 'bu YANLIŞ olmuş', 'öyle   değil canım', 'keşke sormasaydın', 'Böyle olmaz',
    'no, use the other file', "Don't touch that", 'DON’T do that', 'I wish you had asked', 'not like that', 'HAYIR',
  ]
  for (const t of samples) expect(isCorrection(t)).toBe(true)
})

test('isCorrection: yanlış pozitifler yok', () => {
  const samples = ['hayırlı olsun', 'yanlışlıkla sildim mi', 'piano, guitar', 'wrongdoing', 'bunu yap', 'known issue']
  for (const t of samples) expect(isCorrection(t)).toBe(false)
})

test('isCorrection: uygulamanın eklediği bloklar ve uzun metnin gövdesi sayılmaz', () => {
  expect(isCorrection('<system-reminder>The session ... olmamış ... wrong</system-reminder>')).toBe(false)
  expect(isCorrection('<side-sessions-event>None of the sessions; don\'t</side-sessions-event>')).toBe(false)
  expect(isCorrection(`panele taşı lütfen ${'x '.repeat(100)} bu da yanlış`)).toBe(false)
  expect(isCorrection('<system-reminder>not</system-reminder> hayır, öyle değil')).toBe(true)
})

test('lessonLine tek satır "ne oldu → ne yapılır" ve 300 karakter', () => {
  expect(lessonLine('2026-10-15', 'a\nb\n\n  c')).toBe('- 2026-10-15 | DERS | kullanıcı düzeltti → a b c')
  expect(lessonLine('2026-10-15', 'test atlandı ->\n önce test yaz')).toBe('- 2026-10-15 | DERS | test atlandı → önce test yaz')
  expect(lessonLine('2026-10-15', 'ab '.repeat(200)).length).toBe('- 2026-10-15 | DERS | '.length + 300)
  expect(singleLine('x'.repeat(400)).length).toBe(300)
})

test('lessonLine sırları temizler', () => {
  const line = lessonLine('2026-10-15', 'hayır, token: abc123 kullan, ghp_abcdefghijkl ve ' + 'A'.repeat(40))
  expect(line).not.toContain('abc123')
  expect(line).not.toContain('ghp_abcdefghijkl')
  expect(line).not.toContain('A'.repeat(40))
  expect(line).toContain('‹gizli›')
})

test('mainWorktree porcelain ilk kaydı döndürür', () => {
  const out = 'worktree C:/repo\nHEAD abc\nbranch refs/heads/main\n\nworktree C:/repo/.claude/worktrees/x\nHEAD def\ndetached\n'
  expect(mainWorktree(out)).toBe('C:/repo')
  expect(mainWorktree('')).toBe(null)
})

test('parseLessons yorum içindeki biçim örneklerini atlar', () => {
  const doc = [
    '# Dersler', '', '<!-- Biçim:', '- YYYY-MM-DD | DERS | örnek', '- 2026-01-01 | DERS | yorum içi', '-->',
    '- 2026-10-01 | DERS | testi önce yaz', '- 2026-10-02: eski biçim kaydı', '',
  ].join('\n')
  expect(parseLessons(doc)).toEqual(['testi önce yaz', 'eski biçim kaydı'])
})

test('tokenOverlap ve findDuplicate', () => {
  const a = 'önce testi yaz sonra kodu yaz bunu atlama'
  const b = 'testi önce yaz kodu sonra yaz'
  expect(tokenOverlap(a, b)).toBeGreaterThanOrEqual(0.6)
  expect(findDuplicate([a], b)).toBe(a)
  expect(findDuplicate(['tamamen başka bir konu hakkında bir not'], b)).toBeNull()
  expect(tokenOverlap('evet tamam', 'evet tamam')).toBe(0)
})
