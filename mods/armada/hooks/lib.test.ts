import { expect, test } from 'claude-code/testing'

import { addToLayer, classifySkills, claudeQuota, effectiveProjects, dailyTotal, fmtTokens, isKitBehind, kitLines, kitSkillNames, kitSyncToast, kitSyncable, kitVersionLabel, liveLimits, optionList, parseAgyUsage, parseCliUsage, liveRow, parseKitCheck, parseCodexAppServer, parseCodexLine, parseDailySeries, parseDailyUsage, parseGitStatus, parseLastCommit, parseProjectInput, parseProjects, projectForCwd, providerTotal, removeFromLayer, skillSummary, withToday } from './lib'

// Windows-style path without backslash escapes in source.
const win = (path: string) => path.split('/').join(String.fromCharCode(92))

test('parseGitStatus reads branch, ahead/behind, dirty', () => {
  const s = parseGitStatus('## feat/x...origin/feat/x [ahead 2, behind 1]\n M a.ts\n?? b.ts\n')
  expect(s).toEqual({ branch: 'feat/x', ahead: 2, behind: 1, dirty: 2 })
  expect(parseGitStatus('## main\n').dirty).toBe(0)
})

test('parseLastCommit', () => {
  expect(parseLastCommit('1700000000\x1ffix: thing\n')).toEqual({ at: 1_700_000_000_000, subject: 'fix: thing' })
})

test('parseCodexLine maps windows', () => {
  const line = JSON.stringify({
    timestamp: '2026-10-14T10:00:00Z',
    payload: { rate_limits: { primary: { used_percent: 40, window_minutes: 300, resets_at: 1800000000 }, secondary: { used_percent: 12, window_minutes: 10080 } } },
  })
  const row = parseCodexLine(line)
  expect(row?.windows.map(w => w.label)).toEqual(['5-hour', 'weekly'])
  expect(row?.windows[0]?.resetsAt).toBe(1_800_000_000_000)
  expect(parseCodexLine('{"x":1}')).toBe(null)
  expect(parseCodexLine('not json')).toBe(null)
})

test('parseAgyUsage turns what remains into what is used; per window the fullest group counts', () => {
  const bucket = (window: string, remaining_fraction: number) => ({ id: window, window, remaining_fraction, reset_time: '2026-12-24T19:19:48Z' })
  const out = JSON.stringify({ command: { name: 'usage', data: { groups: [{ buckets: [bucket('weekly', 1), bucket('5h', 0.75)] }, { buckets: [bucket('weekly', 0.5)] }] } } })
  const resetsAt = Date.parse('2026-12-24T19:19:48Z')
  expect(parseAgyUsage(out, 42)).toEqual({ provider: 'Antigravity', asOf: 42, missing: null, windows: [
    { label: '5-hour', percentUsed: 25, resetsAt }, { label: 'weekly', percentUsed: 50, resetsAt },
  ] })
  expect(parseAgyUsage('Please sign in', 1)).toBe(null)
  expect(parseAgyUsage('{"error":"x"}', 1)).toBe(null)
  expect(parseAgyUsage('null', 1)).toBe(null)
})

const cliOut = (usage: unknown) => JSON.stringify({ plan: 'team', at: 7, usage })
const USAGE = `You are currently using your subscription to power your Claude Code usage

Current session: 6% used · 2h 43m of 5h · resets Dec 25, 10:20pm (Europe/Istanbul)
Current week (all models): 1% used · day 4 of 7 · resets Dec 29, 7am (Europe/Istanbul)

Last 24h · 696 requests · 14 sessions
  88%  Start fresh when you switch tasks · run /clear`

test('parseCliUsage reads both windows and their resets from the /usage text', () => {
  const now = new Date(2026, 11, 25, 19, 30).getTime()
  expect(parseCliUsage(cliOut(USAGE), now)).toEqual({ row: { provider: 'Claude CLI', plan: 'team', asOf: 7, missing: null, windows: [
    { label: '5-hour', percentUsed: 6, resetsAt: new Date(2026, 11, 25, 22, 20).getTime() },
    { label: 'weekly', percentUsed: 1, resetsAt: new Date(2026, 11, 29, 7).getTime() },
  ] } })
})

test('parseCliUsage: noon, midnight, the turn of the year and a reset it cannot read', () => {
  const now = new Date(2026, 11, 30, 9).getTime()
  const reset = (text: string) => parseCliUsage(cliOut(`Current session: 0% used · ${text}`), now)?.row?.windows[0]?.resetsAt
  expect(reset('resets Dec 30, 12pm (X)')).toBe(new Date(2026, 11, 30, 12).getTime())
  expect(reset('resets Dec 31, 12:05am (X)')).toBe(new Date(2026, 11, 31, 0, 5).getTime())
  expect(reset('resets Jan 2, 7am (X)')).toBe(new Date(2027, 0, 2, 7).getTime())
  expect(reset('resets in a while')).toBe(null)
})

test('parseCliUsage makes up no number: changed text is missing, no second account is no row, no answer is null', () => {
  const row = parseCliUsage(cliOut('Session usage: six percent'), 1)?.row
  expect(row?.windows).toEqual([])
  expect(row?.missing).not.toBe(null)
  const half = parseCliUsage(JSON.stringify({ usage: 'Current session: 6% used' }), 1)?.row
  expect([half?.windows.length, half?.asOf]).toEqual([1, null])
  expect(half?.missing).toContain('weekly')
  expect(parseCliUsage('{}', 1)).toEqual({ row: null })
  for (const out of ['', 'null', 'command not found']) expect(parseCliUsage(out, 1)).toBe(null)
})

test('liveRow drops a window past its reset and says so', () => {
  const row = { provider: 'Claude CLI', asOf: 1, missing: null, windows: [{ label: 'a', percentUsed: 91, resetsAt: 50 }, { label: 'b', percentUsed: 5, resetsAt: 500 }] }
  expect(liveRow(row, 10)).toBe(row)
  expect(liveRow(row, 100).windows.map(w => w.label)).toEqual(['b'])
  expect(liveRow(row, 100).missing).not.toBe(null)
})

test('parseCodexAppServer reads the rateLimits/read answer, stamped now', () => {
  const answer = JSON.stringify({ id: 2, result: { rateLimits: {
    primary: { usedPercent: 7, windowDurationMins: 300, resetsAt: 1800000000 },
    secondary: { usedPercent: 31, windowDurationMins: 10080, resetsAt: null },
  } } })
  const out = ['{"id":1,"result":{}}', '{"method":"account/updated","params":{}}', answer].join('\n')
  const row = parseCodexAppServer(out, 42)
  expect(row?.windows.map(w => [w.label, w.percentUsed])).toEqual([['5-hour', 7], ['weekly', 31]])
  expect(row?.windows[0]?.resetsAt).toBe(1_800_000_000_000)
  expect(row?.asOf).toBe(42)
  expect(parseCodexAppServer('{"id":2,"error":{"message":"not logged in"}}', 1)).toBe(null)
  expect(parseCodexAppServer('', 1)).toBe(null)
})

test('claudeQuota labels and empty state', () => {
  const q = claudeQuota([{ kind: 'five_hour', percentUsed: 30 }, { kind: 'seven_day', percentUsed: 55 }], 1)
  expect(q.windows.map(w => w.label)).toEqual(['5-hour', 'weekly'])
  expect(claudeQuota([], 1).missing).not.toBe(null)
})

test('parseProjects reads "Name=Path", skips malformed and duplicate entries', () => {
  const aiRoot = win('C:/dev/WebShop')
  const list = parseProjects(['MyTool=C:/dev/MyTool', ` WebShop = ${aiRoot} `, 'broken', '=C:/x', 'mytool=C:/y'])
  expect(list.map(p => p.id)).toEqual(['mytool', 'webshop'])
  expect(list[1]?.name).toBe('WebShop')
  expect(list[1]?.root).toBe(aiRoot)
  expect(parseProjects([])).toEqual([])
})

test('optionList splits the stored comma/newline string', () => {
  expect(optionList('A=C:/a b,B=C:/b\nC=C:/c')).toEqual(['A=C:/a b', 'B=C:/b', 'C=C:/c'])
  expect(optionList(['A=C:/a, B=C:/b', 7])).toEqual(['A=C:/a', 'B=C:/b'])
  expect(optionList(' , ')).toEqual([])
  expect(optionList(undefined)).toEqual([])
})

test('projectForCwd is case- and slash-insensitive', () => {
  const list = parseProjects(['MyTool=C:/dev/MyTool'])
  expect(projectForCwd(win('c:/dev/mytool/src'), list)?.id).toBe('mytool')
  expect(projectForCwd('C:/dev/MyToolOther', list)).toBe(null)
  expect(projectForCwd('C:/dev/MyTool', [])).toBe(null)
})

test('liveLimits drops windows whose reset has passed', () => {
  const now = Date.parse('2026-10-14T12:00:00Z')
  const limits = [
    { kind: 'five_hour', percentUsed: 80, resetsAt: '2026-10-14T11:00:00Z' },
    { kind: 'seven_day', percentUsed: 40, resetsAt: '2026-10-20T00:00:00Z' },
    { kind: 'opus', percentUsed: 10 },
  ]
  expect(liveLimits(limits, now).map(l => l.kind)).toEqual(['seven_day', 'opus'])
})

test('claudeQuota keeps the cache time as asOf', () => {
  expect(claudeQuota([{ kind: 'seven_day', percentUsed: 40 }], 500, 100).asOf).toBe(100)
  expect(claudeQuota([], 500).asOf).toBe(500)
  expect(claudeQuota([], 500).missing).toBe('comes after the first answer')
})

const NO_PARTS = { toLive: 0, toKit: 0, unregistered: 0, conflict: 0, broken: 0 }

test('parseKitCheck groups items by what fixes them', () => {
  const items = ['kit-newer', 'missing-live', 'live-newer', 'missing-kit', 'unregistered', 'conflict', 'different', 'broken-link', 'review-due']
    .map((status, i) => ({ path: `f${i}`, status }))
  const out = parseKitCheck(JSON.stringify({ version: 'v', drift: 8, review: 1, items }))
  expect(out?.parts).toEqual({ toLive: 2, toKit: 2, unregistered: 1, conflict: 2, broken: 1 })
})

test('kitLines explains each drift kind in plain words', () => {
  const base = { version: 'v', installed: 'v', drift: 0, review: 0, parts: NO_PARTS }
  expect(kitLines(base)).toEqual([])
  const lines = kitLines({ ...base, drift: 9, parts: { toLive: 2, toKit: 3, unregistered: 1, conflict: 2, broken: 1 } })
  expect(lines).toEqual([
    '2 files updated in the kit, not copied to this machine yet',
    '3 files changed on this machine, not written back to the kit (after Sync: commit in the kit repo)',
    '2 files changed both in the kit and on this machine; merge by hand (see install.ps1 -Check)',
    '1 broken skill link (see install.ps1 -Check)',
  ])
  expect(kitLines({ ...base, drift: 4 })).toEqual(['4 files out of step between the kit and this machine (see install.ps1 -Check)'])
  expect(kitLines({ ...base, installed: 'u' })).toEqual(['v is ready, this machine has u · Update kit'])
  expect(kitSyncable({ ...base, parts: { ...NO_PARTS, toLive: 2, toKit: 1, conflict: 4 } })).toBe(3)
  expect(kitSyncable(null)).toBe(0)
  expect(kitLines({ ...base, review: 2 })).toEqual(['2 facts not reviewed for 30 days · REVIEW.md'])
})

test('kitSyncToast says what moved and what is left', () => {
  expect(kitSyncToast('{"toLive":2,"toKit":0,"left":0}')).toBe('Kit synced: 2 files to this machine')
  expect(kitSyncToast('noise\n{"toLive":1,"toKit":3,"left":1}')).toBe(
    'Kit synced: 1 file to this machine, 3 files to the kit · waiting for a commit in the kit repo · 1 file must be merged by hand',
  )
  expect(kitSyncToast('{"toLive":0,"toKit":0,"left":0}')).toBe('Kit: already in sync')
  expect(kitSyncToast('{"toLive":0,"toKit":0,"left":2}')).toBe('Kit: nothing to sync, 2 files must be merged by hand')
  expect(kitSyncToast('boom')).toBeNull()
})

test('parseKitCheck reads the -Check -Json line', () => {
  const out = parseKitCheck('{"version":"2026.10.1","drift":2,"review":1,"items":[]}')
  expect(out).toEqual({ version: '2026.10.1', installed: '', drift: 2, review: 1, parts: NO_PARTS })
  expect(parseKitCheck('{"version":"x","drift":0,"review":0,"items":[]}')?.drift).toBe(0)
})

test('parseKitCheck skips warning lines printed after the JSON', () => {
  const text = '{"version":"1.28","drift":0,"review":0,"items":[]}\r\nWARNING: Claude Code 2.1.325 is too old\r\n'
  expect(parseKitCheck(text)?.version).toBe('1.28')
})

test('parseKitCheck returns null for malformed input', () => {
  expect(parseKitCheck('not json')).toBeNull()
  expect(parseKitCheck('{"drift":"1"}')).toBeNull()
  expect(parseKitCheck('')).toBeNull()
})

test('isKitBehind compares installed with repo version', () => {
  const k = { version: '2026.10.2', installed: '2026.10.1', drift: 0, review: 0, parts: NO_PARTS }
  expect(isKitBehind(k)).toBe(true)
  expect(isKitBehind({ ...k, installed: '2026.10.2' })).toBe(false)
  expect(isKitBehind({ ...k, installed: '' })).toBe(false)
  expect(isKitBehind(null)).toBe(false)
})

test('kitVersionLabel prefers installed version', () => {
  expect(kitVersionLabel({ version: '2026.10.2', installed: '2026.10.1', drift: 0, review: 0, parts: NO_PARTS })).toBe('v2026.10.1')
  expect(kitVersionLabel({ version: '2026.10.2', installed: '', drift: 0, review: 0, parts: NO_PARTS })).toBe('v2026.10.2')
  expect(kitVersionLabel(null)).toBe('')
})

test('parseDailyUsage validates and sorts sessions by total', () => {
  const raw = JSON.stringify({
    date: '2026-10-19',
    providers: [
      { provider: 'Claude', sessions: [
        { id: 'a', title: 'small', project: 'P', model: 'm', input: 1, cacheWrite: 2, cacheRead: 3, output: 4, total: 10, lastAt: 5 },
        { id: 'b', title: 'big', project: 'P', model: 'm', input: 10, cacheWrite: 0, cacheRead: 0, output: 90, total: 100, lastAt: 6 },
        { id: 'bad' },
      ] },
    ],
  })
  const d = parseDailyUsage(raw)
  expect(d?.date).toBe('2026-10-19')
  expect(d?.providers[0]?.sessions.map(s => s.id)).toEqual(['b', 'a'])
  expect(parseDailyUsage('nope')).toBe(null)
  expect(parseDailyUsage('{"providers":3}')).toBe(null)
})

test('providerTotal and dailyTotal sum sessions', () => {
  const s = (total: number) => ({ id: String(total), title: '', project: '', model: '', input: 0, cacheWrite: 0, cacheRead: 0, output: total, total, lastAt: 0 })
  const claude = { provider: 'Claude', sessions: [s(10), s(5)], missing: null }
  const codex = { provider: 'Codex', sessions: [s(7)], missing: null }
  expect(providerTotal(claude).total).toBe(15)
  expect(providerTotal(claude).output).toBe(15)
  expect(dailyTotal([claude, codex])).toBe(22)
})

test('fmtTokens is short and readable', () => {
  expect(fmtTokens(0)).toBe('0')
  expect(fmtTokens(950)).toBe('950')
  expect(fmtTokens(12_400)).toBe('12.4k')
  expect(fmtTokens(340_000)).toBe('340k')
  expect(fmtTokens(2_350_000)).toBe('2.35M')
  expect(fmtTokens(1_200_000_000)).toBe('1.2B')
})

test('parseDailySeries keeps well-formed days in order, drops the rest', () => {
  const raw = JSON.stringify({ days: [{ date: '2026-10-22', total: 5 }, { date: 'x' }, { date: '2026-10-23', total: 9 }] })
  expect(parseDailySeries(raw)).toEqual([{ date: '2026-10-22', total: 5 }, { date: '2026-10-23', total: 9 }])
  expect(parseDailySeries('nope')).toBe(null)
  expect(parseDailySeries('{"days":3}')).toBe(null)
  expect(parseDailySeries('{"days":[]}')).toBe(null)
})

const NO_LAYER = { added: [], hidden: [] }

test('effectiveProjects: option + added, first id wins, hidden ids removed', () => {
  const opt = ['MyTool=C:/a', 'Game=D:/game']
  expect(effectiveProjects(opt, NO_LAYER).map(p => p.id)).toEqual(['mytool', 'game'])
  const layer = { added: ['New=C:/new', 'mytool=C:/elsewhere', 'broken'], hidden: ['game'] }
  const list = effectiveProjects(opt, layer)
  expect(list.map(p => [p.id, p.root])).toEqual([['mytool', 'C:/a'], ['new', 'C:/new']])
})

test('parseProjectInput accepts Name=Path and names the reason otherwise', () => {
  expect(parseProjectInput(' Game = D:/game ')).toEqual({ project: { id: 'game', name: 'Game', root: 'D:/game' } })
  expect(parseProjectInput('D:/game')).toHaveProperty('error')
  expect(parseProjectInput('=D:/game')).toHaveProperty('error')
  expect(parseProjectInput('!!!=D:/game')).toHaveProperty('error')
})

test('addToLayer stores a new entry, un-hides a hidden id and does not duplicate an option project', () => {
  const opt = ['Game=D:/game']
  const added = addToLayer(NO_LAYER, opt, { id: 'new', name: 'New', root: 'C:/new' })
  expect(added).toEqual({ added: ['New=C:/new'], hidden: [] })
  const back = addToLayer({ added: [], hidden: ['game'] }, opt, { id: 'game', name: 'Game', root: 'D:/game' })
  expect(back).toEqual({ added: [], hidden: [] })
})

test('removeFromLayer drops an added entry, hides an option project, and never touches the others', () => {
  const opt = ['Game=D:/game']
  const layer = { added: ['New=C:/new', 'Other=C:/other'], hidden: [] }
  expect(removeFromLayer(layer, opt, 'new')).toEqual({ added: ['Other=C:/other'], hidden: [] })
  expect(removeFromLayer(layer, opt, 'game')).toEqual({ added: layer.added, hidden: ['game'] })
  expect(removeFromLayer({ added: [], hidden: ['game'] }, opt, 'game').hidden).toEqual(['game'])
})

test('skills: kit folders, external and ignore count as kit; the rest is this env only', () => {
  const kit = kitSkillNames(['tempo', 'cleanup'], { external: [{ name: 'graphify' }, { bad: 1 }], ignore: ['learned'] })
  const rows = classifySkills(['tempo', 'graphify', 'learned', 'my-own'], ['proj-skill', 'cleanup'], kit)
  expect(rows.map(r => `${r.name}:${r.where}:${r.isKit}`)).toEqual([
    'cleanup:project:true', 'graphify:user:true', 'learned:user:true', 'tempo:user:true',
    'my-own:user:false', 'proj-skill:project:false',
  ])
  expect(skillSummary(rows)).toBe('6 skills · 2 in this env only')
  expect(skillSummary(classifySkills(['a'], [], null))).toBe('1 skill')
  expect(skillSummary([])).toBe('')
})

test('withToday ends the trend with today, at the same length', async () => {
  const days = [{ date: '2026-10-17', total: 1 }, { date: '2026-10-18', total: 2 }]
  // The scan was made today: its own (older) reading of today is replaced.
  expect(withToday(days, '2026-10-18', 9)).toEqual([{ date: '2026-10-17', total: 1 }, { date: '2026-10-18', total: 9 }])
  // Yesterday's scan: the window moves on by a day.
  expect(withToday(days, '2026-10-19', 9)).toEqual([{ date: '2026-10-18', total: 2 }, { date: '2026-10-19', total: 9 }])
})
