import { expect, test } from 'claude-code/testing'

import { EMPTY, HISTORY_LEN, parseGpu, parseSample, ramPct, sparkText, takeLines, toneOf, withSample } from './hardwareLib'

// Real lines captured on DEV-PC (2026-10-18)
const PS_LINE = '{"host":"DEV-PC","cpu":20,"disks":[{"s":254870024192,"f":78485442560,"n":"C:"},{"s":1000203087872,"f":844789116928,"n":"D:"}],"ramFree":19522820,"ramTotal":33467328}'
const GPU_LINE = 'NVIDIA GeForce GTX 1050, 0, 3463, 4096, 49'

test('a PowerShell line becomes a sample', () => {
  const s = parseSample(PS_LINE, 1)
  expect(s?.host).toBe('DEV-PC')
  expect(s?.cpuPct).toBe(20)
  expect(s?.ramTotalGb).toBe(31.9)
  expect(Math.round(ramPct(s!))).toBe(42)
  expect(s?.disks.map(d => d.name)).toEqual(['C:', 'D:'])
  expect(s?.disks[0]?.usedPct).toBe(69.2)
  expect(s?.disks[1]?.freeGb).toBe(787)
})

test('a single disk sent as an object is read too, a broken line gives null', () => {
  const one = parseSample('{"cpu":5,"ramFree":1048576,"ramTotal":2097152,"disks":{"n":"C:","f":50,"s":100}}', 1)
  expect(one?.disks).toEqual([{ name: 'C:', usedPct: 50, freeGb: 0 }])
  expect(parseSample('WARNING: something', 1)).toBe(null)
  expect(parseSample('{"cpu":5}', 1)).toBe(null)
})

test('nvidia-smi line', () => {
  expect(parseGpu(GPU_LINE)).toEqual({ name: 'NVIDIA GeForce GTX 1050', utilPct: 0, vramUsedMb: 3463, vramTotalMb: 4096, tempC: 49 })
  expect(parseGpu('[N/A], 0, 1, 2, 3')?.name).toBe('[N/A]')
  expect(parseGpu('NVIDIA, [N/A], 1, 2, 3')).toBe(null)
})

test('chunked output is split into lines', () => {
  const a = takeLines('', '{"a":1}\r\n{"b"')
  expect(a.lines).toEqual(['{"a":1}'])
  expect(takeLines(a.rest, ':2}\n').lines).toEqual(['{"b":2}'])
})

test('capped history, tone and sparkline', () => {
  let st = EMPTY
  const s = parseSample(PS_LINE, 1)!
  for (let i = 0; i < HISTORY_LEN + 5; i++) st = withSample(st, s)
  expect(st.history.cpu.length).toBe(HISTORY_LEN)
  expect(toneOf(69)).toBe('success')
  expect(toneOf(70)).toBe('warning')
  expect(toneOf(95)).toBe('error')
  expect(sparkText([0, 50, 100], 10)).toBe('▁▅█')
})
