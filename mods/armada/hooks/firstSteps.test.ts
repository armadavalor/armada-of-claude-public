import { expect, test } from 'claude-code/testing'

import { firstSteps, hideKey } from './firstSteps'

const done = { isRepo: true, hasClaudeMd: true, hasMemory: true, isListed: true }

test('firstSteps is null once every step is done', () => {
  expect(firstSteps(done)).toBe(null)
})

test('firstSteps keeps the order and marks what is done', () => {
  const steps = firstSteps({ isRepo: true, hasClaudeMd: false, hasMemory: false, isListed: true })
  expect(steps?.map(s => [s.key, s.isDone])).toEqual([['git', true], ['claude', false], ['init', false], ['hub', true]])
})

test('a bare folder shows every step open', () => {
  const steps = firstSteps({ isRepo: false, hasClaudeMd: false, hasMemory: false, isListed: false })
  expect(steps?.every(s => !s.isDone)).toBe(true)
})

test('a folder that already has CLAUDE.md or project memory is not new', () => {
  const bare = { isRepo: false, hasClaudeMd: false, hasMemory: false, isListed: false }
  expect(firstSteps({ ...bare, hasClaudeMd: true })).toBe(null)
  expect(firstSteps({ ...bare, hasMemory: true })).toBe(null)
})

test('hideKey ignores case, slash style and trailing separator', () => {
  const k = hideKey('C:\\dev\\My Project\\')
  expect(hideKey('c:/dev/my project')).toBe(k)
  expect(hideKey('C:\\dev\\My Project')).toBe(k)
})
