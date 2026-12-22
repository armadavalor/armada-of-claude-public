import { expect, test } from 'claude-code/testing'

import { findDuplicate, isCorrection, lessonLine, mainWorktree, parseLessons, singleLine, tokenOverlap } from './reflectLib'

test('isCorrection: correction phrases', () => {
  const samples = [
    'No, do it the other way', 'this is WRONG', 'not   like that please', 'i wish you had not asked', 'That is wrong',
    'no, use the other file', "Don't touch that", 'DON’T do that', 'I wish you had asked', 'not like that', 'WRONG',
  ]
  for (const t of samples) expect(isCorrection(t)).toBe(true)
})

test('isCorrection: no false positives', () => {
  const samples = ['nothing, thanks', 'did I delete it wrongly', 'piano, guitar', 'wrongdoing', 'do this', 'known issue']
  for (const t of samples) expect(isCorrection(t)).toBe(false)
})

test('isCorrection: blocks added by the app and the body of a long text do not count', () => {
  expect(isCorrection('<system-reminder>The session ... don\'t ... wrong</system-reminder>')).toBe(false)
  expect(isCorrection('<side-sessions-event>None of the sessions; don\'t</side-sessions-event>')).toBe(false)
  expect(isCorrection(`move it to the panel please ${'x '.repeat(100)} this is wrong too`)).toBe(false)
  expect(isCorrection('<system-reminder>not</system-reminder> no, not like that')).toBe(true)
})

test('lessonLine: one line "what happened → what to do", 300 characters', () => {
  expect(lessonLine('2026-10-15', 'a\nb\n\n  c')).toBe('- 2026-10-15 | LESSON | user corrected → a b c')
  expect(lessonLine('2026-10-15', 'test skipped ->\n write the test first')).toBe('- 2026-10-15 | LESSON | test skipped → write the test first')
  expect(lessonLine('2026-10-15', 'ab '.repeat(200)).length).toBe('- 2026-10-15 | LESSON | '.length + 300)
  expect(singleLine('x'.repeat(400)).length).toBe(300)
})

test('lessonLine scrubs secrets', () => {
  const line = lessonLine('2026-10-15', 'no, use token: abc123, ghp_abcdefghijkl and ' + 'A'.repeat(40))
  expect(line).not.toContain('abc123')
  expect(line).not.toContain('ghp_abcdefghijkl')
  expect(line).not.toContain('A'.repeat(40))
  expect(line).toContain('‹redacted›')
})

test('mainWorktree returns the first porcelain entry', () => {
  const out = 'worktree C:/repo\nHEAD abc\nbranch refs/heads/main\n\nworktree C:/repo/.claude/worktrees/x\nHEAD def\ndetached\n'
  expect(mainWorktree(out)).toBe('C:/repo')
  expect(mainWorktree('')).toBe(null)
})

test('parseLessons skips format examples inside comments', () => {
  const doc = [
    '# Lessons', '', '<!-- Format:', '- YYYY-MM-DD | LESSON | example', '- 2026-01-01 | LESSON | inside a comment', '-->',
    '- 2026-10-01 | LESSON | write the test first', '- 2026-10-02: entry in the old format', '',
  ].join('\n')
  expect(parseLessons(doc)).toEqual(['write the test first', 'entry in the old format'])
})

test('tokenOverlap and findDuplicate', () => {
  const a = 'write the test first then write the code and never skip this'
  const b = 'first write the test then the code'
  expect(tokenOverlap(a, b)).toBeGreaterThanOrEqual(0.6)
  expect(findDuplicate([a], b)).toBe(a)
  expect(findDuplicate(['a note about some completely different topic'], b)).toBeNull()
  expect(tokenOverlap('yes okay', 'yes okay')).toBe(0)
})
