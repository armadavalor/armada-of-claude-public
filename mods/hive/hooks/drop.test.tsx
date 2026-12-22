import { expect, mock, test } from 'claude-code/testing'

const MIN = 60_000
const START = new Date(2026, 11, 22, 12, 0).getTime()
const RULES = JSON.stringify({ health: [], schedule: [{ name: 'midday', daily: '11:30', prompt: 'hive: midday' }] })
const STOPPED = 'the session was stopped and nobody has sent input since'

test('a routine dropped after Esc is not lost: it is sent again, one time, after the user types', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const store = new Map<string, unknown>()
  const sent: string[] = []
  let isStopped = true
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.root', () => ({ value: 'C:/dev/myapp' }))
  on('session.usage', () => ({ value: { rateLimits: [], context: { percent: 10 } } as never }))
  on('env.get', () => ({ value: undefined }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.exists', (_, e) => ({ value: e.path.endsWith('hive.json') }))
  on('fs.read', () => ({ value: RULES }))
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => { store.set(e.key, e.value); return { value: undefined } })
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => {
    if (e.origin.kind === 'composer') return { text: e.text }
    if (isStopped) return { drop: STOPPED }
    sent.push(e.text)
    return { text: e.text }
  })

  await $.session.start({ cwd: 'C:/dev/myapp', surface: 'desktop', isInteractive: true })
  await clock.advance(3 * MIN)
  expect(sent).toEqual([])

  isStopped = false
  await $.prompt.submit({ text: 'go on', origin: { kind: 'composer' }, wait: false })
  await clock.advance(90 * MIN)
  expect(sent.filter(s => s === 'hive: midday')).toHaveLength(1)
})
