import { expect, test } from 'claude-code/testing'

import { addToLayer, bar, classifySkills, claudeQuota, effectiveProjects, dailyTotal, fmtTokens, isKitBehind, kitLines, kitSkillNames, kitSyncToast, kitSyncable, kitVersionLabel, liveLimits, optionList, parseKitCheck, parseCodexAppServer, parseCodexLine, parseDailySeries, parseDailyUsage, parseGitStatus, parseLastCommit, parseProjectInput, parseProjects, projectForCwd, providerTotal, removeFromLayer, skillSummary } from './lib'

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
  expect(row?.windows.map(w => w.label)).toEqual(['5 saat', 'haftalık'])
  expect(row?.windows[0]?.resetsAt).toBe(1_800_000_000_000)
  expect(parseCodexLine('{"x":1}')).toBe(null)
  expect(parseCodexLine('not json')).toBe(null)
})

test('parseCodexAppServer reads the rateLimits/read answer, stamped now', () => {
  const answer = JSON.stringify({ id: 2, result: { rateLimits: {
    primary: { usedPercent: 7, windowDurationMins: 300, resetsAt: 1800000000 },
    secondary: { usedPercent: 31, windowDurationMins: 10080, resetsAt: null },
  } } })
  const out = ['{"id":1,"result":{}}', '{"method":"account/updated","params":{}}', answer].join('\n')
  const row = parseCodexAppServer(out, 42)
  expect(row?.windows.map(w => [w.label, w.percentUsed])).toEqual([['5 saat', 7], ['haftalık', 31]])
  expect(row?.windows[0]?.resetsAt).toBe(1_800_000_000_000)
  expect(row?.asOf).toBe(42)
  expect(parseCodexAppServer('{"id":2,"error":{"message":"not logged in"}}', 1)).toBe(null)
  expect(parseCodexAppServer('', 1)).toBe(null)
})

test('claudeQuota labels and empty state', () => {
  const q = claudeQuota([{ kind: 'five_hour', percentUsed: 30 }, { kind: 'seven_day', percentUsed: 55 }], 1)
  expect(q.windows.map(w => w.label)).toEqual(['5 saat', 'haftalık'])
  expect(claudeQuota([], 1).missing).not.toBe(null)
})

test('parseProjects reads "Ad=Yol", skips malformed and duplicate entries', () => {
  const aiRoot = win('C:/dev/WebShop')
  const list = parseProjects(['MyTool=C:/dev/MyTool', ` WebShop = ${aiRoot} `, 'bozuk', '=C:/x', 'mytool=C:/y'])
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

test('bar fills proportionally and clamps', () => {
  expect(bar(50, 10)).toBe('█████░░░░░')
  expect(bar(0, 4)).toBe('░░░░')
  expect(bar(150, 4)).toBe('████')
  expect(bar(-5, 4)).toBe('░░░░')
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
  expect(claudeQuota([], 500).missing).toBe('ilk yanıttan sonra gelir')
})

const NO_PARTS = { toLive: 0, toKit: 0, unregistered: 0, conflict: 0, broken: 0 }

test('parseKitCheck groups items by what fixes them', () => {
  const items = ['kit-yeni', 'canlida-yok', 'canli-yeni', 'kitte-yok', 'kayitsiz', 'cakisma', 'farkli', 'kirik-atif', 'gozden-gecir']
    .map((status, i) => ({ path: `f${i}`, status }))
  const out = parseKitCheck(JSON.stringify({ version: 'v', drift: 8, review: 1, items }))
  expect(out?.parts).toEqual({ toLive: 2, toKit: 2, unregistered: 1, conflict: 2, broken: 1 })
})

test('kitLines explains each drift kind in plain words', () => {
  const base = { version: 'v', installed: 'v', drift: 0, review: 0, parts: NO_PARTS }
  expect(kitLines(base)).toEqual([])
  const lines = kitLines({ ...base, drift: 9, parts: { toLive: 2, toKit: 3, unregistered: 1, conflict: 2, broken: 1 } })
  expect(lines).toEqual([
    'Kit: 2 dosya kitte güncellendi, bu makineye henüz kopyalanmadı',
    'Kit: 3 dosya bu makinede değişti, kite geri yazılmadı (eşitleyince kit reposunda commit bekler)',
    'Kit: 2 dosya hem kitte hem makinede değişti; elle birleştir (install.ps1 -Check listeler)',
    'Kit: 1 skill bağlantısı kırık (install.ps1 -Check listeler)',
  ])
  expect(kitLines({ ...base, drift: 4 })).toEqual(['Kit: 4 dosya kitle bu makine arasında farklı (install.ps1 -Check listeler)'])
  expect(kitLines({ ...base, installed: 'u' })).toEqual(['Kit: v hazır, bu makinede u kurulu · ⬆ Kiti güncelle'])
  expect(kitSyncable({ ...base, parts: { ...NO_PARTS, toLive: 2, toKit: 1, conflict: 4 } })).toBe(3)
  expect(kitSyncable(null)).toBe(0)
  expect(kitLines({ ...base, review: 2 })).toEqual(['Kit: 2 bilgi 30 günü geçti · GOZDEN-GECIR.md'])
})

test('kitSyncToast says what moved and what is left', () => {
  expect(kitSyncToast('{"toLive":2,"toKit":0,"left":0}')).toBe('Kit eşitlendi: 2 dosya bu makineye yazıldı')
  expect(kitSyncToast('noise\n{"toLive":1,"toKit":3,"left":1}')).toBe(
    'Kit eşitlendi: 1 dosya bu makineye, 3 dosya kite yazıldı · kit reposunda commit bekliyor · 1 dosya elle birleştirilmeli',
  )
  expect(kitSyncToast('{"toLive":0,"toKit":0,"left":0}')).toBe('Kit: zaten eşit')
  expect(kitSyncToast('{"toLive":0,"toKit":0,"left":2}')).toBe('Kit: eşitlenecek dosya yok, 2 dosya elle birleştirilmeli')
  expect(kitSyncToast('boom')).toBeNull()
})

test('parseKitCheck reads the -Check -Json line', () => {
  const out = parseKitCheck('{"version":"2026.10.1","drift":2,"review":1,"items":[]}')
  expect(out).toEqual({ version: '2026.10.1', installed: '', drift: 2, review: 1, parts: NO_PARTS })
  expect(parseKitCheck('{"version":"x","drift":0,"review":0,"items":[]}')?.drift).toBe(0)
})

test('parseKitCheck skips warning lines printed after the JSON', () => {
  const text = '{"version":"1.28","drift":0,"review":0,"items":[]}\r\nWARNING: Claude Code 2.1.325 eski\r\n'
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
        { id: 'a', title: 'küçük', project: 'P', model: 'm', input: 1, cacheWrite: 2, cacheRead: 3, output: 4, total: 10, lastAt: 5 },
        { id: 'b', title: 'büyük', project: 'P', model: 'm', input: 10, cacheWrite: 0, cacheRead: 0, output: 90, total: 100, lastAt: 6 },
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
  const opt = ['MyTool=C:/a', 'Oyun=D:/oyun']
  expect(effectiveProjects(opt, NO_LAYER).map(p => p.id)).toEqual(['mytool', 'oyun'])
  const layer = { added: ['Yeni=C:/yeni', 'mytool=C:/baska', 'bozuk'], hidden: ['oyun'] }
  const list = effectiveProjects(opt, layer)
  expect(list.map(p => [p.id, p.root])).toEqual([['mytool', 'C:/a'], ['yeni', 'C:/yeni']])
})

test('parseProjectInput accepts Ad=Yol and names the reason otherwise', () => {
  expect(parseProjectInput(' Oyun = D:/oyun ')).toEqual({ project: { id: 'oyun', name: 'Oyun', root: 'D:/oyun' } })
  expect(parseProjectInput('D:/oyun')).toHaveProperty('error')
  expect(parseProjectInput('=D:/oyun')).toHaveProperty('error')
  expect(parseProjectInput('!!!=D:/oyun')).toHaveProperty('error')
})

test('addToLayer stores a new entry, un-hides a hidden id and does not duplicate an option project', () => {
  const opt = ['Oyun=D:/oyun']
  const added = addToLayer(NO_LAYER, opt, { id: 'yeni', name: 'Yeni', root: 'C:/yeni' })
  expect(added).toEqual({ added: ['Yeni=C:/yeni'], hidden: [] })
  const back = addToLayer({ added: [], hidden: ['oyun'] }, opt, { id: 'oyun', name: 'Oyun', root: 'D:/oyun' })
  expect(back).toEqual({ added: [], hidden: [] })
})

test('removeFromLayer drops an added entry, hides an option project, and never touches the others', () => {
  const opt = ['Oyun=D:/oyun']
  const layer = { added: ['Yeni=C:/yeni', 'Öteki=C:/oteki'], hidden: [] }
  expect(removeFromLayer(layer, opt, 'yeni')).toEqual({ added: ['Öteki=C:/oteki'], hidden: [] })
  expect(removeFromLayer(layer, opt, 'oyun')).toEqual({ added: layer.added, hidden: ['oyun'] })
  expect(removeFromLayer({ added: [], hidden: ['oyun'] }, opt, 'oyun').hidden).toEqual(['oyun'])
})

test('skills: kit folders, external and ignore count as kit; the rest is this env only', () => {
  const kit = kitSkillNames(['tempo', 'temizlik'], { external: [{ name: 'graphify' }, { bad: 1 }], ignore: ['learned'] })
  const rows = classifySkills(['tempo', 'graphify', 'learned', 'my-own'], ['proj-skill', 'temizlik'], kit)
  expect(rows.map(r => `${r.name}:${r.where}:${r.isKit}`)).toEqual([
    'graphify:kullanıcı:true', 'learned:kullanıcı:true', 'temizlik:proje:true', 'tempo:kullanıcı:true',
    'my-own:kullanıcı:false', 'proj-skill:proje:false',
  ])
  expect(skillSummary(rows)).toBe('6 skill · 2 yalnız bu env')
  expect(skillSummary(classifySkills(['a'], [], null))).toBe('1 skill')
  expect(skillSummary([])).toBe('')
})
