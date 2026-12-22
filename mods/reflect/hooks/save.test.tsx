import { expect, mock, test } from 'claude-code/testing'

const ROOT = 'C:/dev/myapp'
const PATH = `${ROOT}/docs/LESSONS.md`
const FIX = "no, that's wrong, run the tests first"
const BAND = { hasSurvey: false, isWorking: false, isCollapsed: false, maxRows: 3, bodyColumns: 80, scroll: { offset: 0, bodyRows: 3 }, view: {} }

test('when another session writes in between, both lessons are kept', async ($, on) => {
  mock.clock(on, { now: 0 })
  let doc = '# Lessons\n'
  let version = 1
  let isRaced = false
  on('session.cwd', () => ({ value: ROOT }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: `worktree ${ROOT}\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.exists', () => ({ value: true }))
  on('fs.stat', () => ({ value: { kind: 'file', size: doc.length, mtimeMs: 1, isLink: false, version } }))
  on('fs.read', () => {
    const value = doc
    if (!isRaced) { // the other session writes right after our first read
      isRaced = true
      doc += '- 2026-12-22: lesson from the other session\n'
      version++
    }
    return { value }
  })
  on('fs.write', (_, e) => {
    expect(e.path.replaceAll('\\', '/')).toBe(PATH)
    if (e.ifVersion !== version) return { value: { isSet: false, version } }
    doc = e.text
    return { value: { isSet: true, version: ++version } }
  })
  const toasts: string[] = []
  on('ui.toast', (_, e) => { toasts.push(e.text); return { value: undefined } })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await $.prompt.submit({ text: FIX, origin: { kind: 'composer' }, wait: false })
  const ui = await $.ui.mount({ plugin: 'reflect', surface: 'desktop', component: 'AbovePrompt', props: BAND })
  await ui.press({ key: 'save' })

  expect(toasts).toEqual(['Lesson saved: docs/LESSONS.md'])
  expect(doc).toContain('lesson from the other session')
  expect(doc).toContain('run the tests first')
})
