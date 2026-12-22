import { expect, test } from 'claude-code/testing'

import {
  addApproval, allUnderTemp, approvalKey, classify, consumeApproval, formatReason, gitSummary, hasApproval,
  isUnderRoot, normalizePath, resolveTarget, APPROVAL_TTL_MS, RETRY_TTL_MS, dropUnresolved, isUnresolvedKey, joinPath, isAbsolute,
} from './blastRadiusLib'

const kinds = (cmd: string) => classify(cmd).map(f => f.kind)

test('classify: destructive commands are flagged', () => {
  expect(kinds('rm -rf build')).toEqual(['rm'])
  expect(kinds('rm -R dist')).toEqual(['rm'])
  expect(kinds('rm -fr a b')).toEqual(['rm'])
  expect(kinds('rm --recursive x')).toEqual(['rm'])
  expect(kinds('rmdir /s /q C:\\proj')).toEqual(['rmdir'])
  expect(kinds('rd /s /q out')).toEqual(['rmdir'])
  expect(kinds('del /f/s/q *.tmp')).toEqual(['rmdir'])
  expect(kinds('Remove-Item -Recurse -Force .\\node_modules')).toEqual(['remove-item'])
  expect(kinds('ri foo -r')).toEqual(['remove-item'])
  expect(kinds('git clean -fdx')).toEqual(['git-clean'])
  expect(kinds('git clean -f -d')).toEqual(['git-clean'])
  expect(kinds('git reset --hard HEAD~1')).toEqual(['git-reset'])
  expect(kinds('git -C repo reset --hard')).toEqual(['git-reset'])
  expect(kinds('git checkout -- .')).toEqual(['git-restore'])
  expect(kinds('git restore .')).toEqual(['git-restore'])
  expect(kinds('find . -name "*.log" -delete')).toEqual(['find-delete'])
})

test('classify: harmless commands are not flagged', () => {
  const safe = [
    'rm file.txt', 'rm -f file.txt', 'ls -la', 'git reset --soft HEAD~1', 'git reset HEAD file', 'git clean -n -fd',
    'git clean -f', 'git checkout main', 'git checkout -- src/a.ts', 'git restore --staged .', 'git status',
    'Remove-Item foo.txt -Force', 'rmdir emptydir', 'del file.txt', 'find . -name x', 'echo hello',
    'rm -Force foo.txt',
  ]
  for (const c of safe) expect(kinds(c)).toEqual([])
})

test('classify: chains, subshells and wrappers', () => {
  expect(kinds('cd x && rm -rf y')).toEqual(['rm'])
  expect(kinds('echo a; git reset --hard')).toEqual(['git-reset'])
  expect(kinds('bash -c "rm -rf /tmp/x"')).toEqual(['rm'])
  expect(kinds('sudo rm -rf /var/x')).toEqual(['rm'])
  expect(kinds('powershell -Command "Remove-Item -Recurse x"')).toEqual(['remove-item'])
  expect(kinds('echo "rm -rf"')).toEqual([])
})

test('classify: a heredoc body is not a command, what comes before and after is caught', () => {
  const body = 'print(s.replace("x","rm -rf other").not.toBe(base))'
  for (const op of ["<<'EOF'", '<<EOF', '<<"EOF"', '<<-EOF']) {
    expect(kinds(`python - ${op}\n${body}\nEOF`)).toEqual([])
    expect(kinds(`rm -rf before && python - ${op}\n${body}\nEOF`)).toEqual(['rm'])
    expect(kinds(`python - ${op}\n${body}\nEOF\nrm -rf after`)).toEqual(['rm'])
  }
  expect(kinds("cat <<-EOF\n\trm -rf x\n\tEOF\nrm -rf y")[0]).toBe('rm')
  expect(classify("cat <<-EOF\n\trm -rf x\n\tEOF\nrm -rf y").map(f => f.targets)).toEqual([['y']])
  expect(kinds("cat <<A <<B\nrm -rf a\nA\nrm -rf b\nB")).toEqual([])
  expect(kinds("cat <<'EOF'\nrm -rf unterminated")).toEqual([])
})

test('classify: targets', () => {
  expect(classify('rm -rf a "b c"')[0]?.targets).toEqual(['a', 'b c'])
  expect(classify('Remove-Item -Path C:\\x -Recurse')[0]?.targets).toEqual(['C:\\x'])
  expect(classify('find /tmp/a /tmp/b -name x -delete')[0]?.targets).toEqual(['/tmp/a', '/tmp/b'])
  expect(classify('git reset --hard')[0]?.repo).toBe(true)
})

test('normalizePath: Windows, MSYS, cygdrive, .. and letter case', () => {
  expect(normalizePath('C:\\Users\\X\\AppData')).toBe('c:/users/x/appdata')
  expect(normalizePath('/c/Users/X/AppData')).toBe('c:/users/x/appdata')
  expect(normalizePath('/cygdrive/c/Users/X')).toBe('c:/users/x')
  expect(normalizePath('C:/a/b/../c/./d/')).toBe('c:/a/c/d')
  expect(normalizePath('/tmp/x')).toBe('/tmp/x')
})

test('isUnderRoot: short/long names, MSYS form, strictly below, escape', () => {
  const long = 'C:\\Users\\DEVUSER-PC\\AppData\\Local\\Temp'
  const short = 'C:\\Users\\DEVUSE~1\\AppData\\Local\\Temp'
  expect(isUnderRoot(`${short}\\claude\\x`, long)).toBe(true)
  expect(isUnderRoot(`${long}\\claude\\x`, short)).toBe(true)
  expect(isUnderRoot('/c/Users/DEVUSE~1/AppData/Local/Temp/claude/a/b', long)).toBe(true)
  expect(isUnderRoot(long, long)).toBe(false)
  expect(isUnderRoot(`${long}\\..\\Documents\\x`, long)).toBe(false)
  expect(isUnderRoot('C:\\Users\\DEVUSE~1\\Documents\\x', long)).toBe(false)
  expect(isUnderRoot('/tmp/a', '/tmp')).toBe(true)
  expect(isUnderRoot('C:\\other\\Temp\\a', long)).toBe(false)
})

test('resolveTarget: relative paths resolve, variables and wildcards give null', () => {
  expect(resolveTarget('out', 'C:\\proj')).toBe('c:/proj/out')
  expect(resolveTarget('..\\x', 'C:\\proj\\sub')).toBe('c:/proj/x')
  expect(resolveTarget('$TEMP/x', 'C:\\proj')).toBeNull()
  expect(resolveTarget('%TEMP%\\x', 'C:\\proj')).toBeNull()
  expect(resolveTarget('~/x', 'C:\\proj')).toBeNull()
  expect(resolveTarget('*/x', 'C:\\proj')).toBeNull()
  expect(resolveTarget('C:\\t\\*', 'C:\\proj')).toBe('c:/t/*')
})

test('allUnderTemp', () => {
  const roots = ['C:\\Users\\DEVUSER-PC\\AppData\\Local\\Temp', '/tmp']
  const T = 'C:\\Users\\DEVUSE~1\\AppData\\Local\\Temp\\claude'
  expect(allUnderTemp(classify(`rm -rf ${T}\\scratch`), 'C:\\proj', roots)).toBe(true)
  expect(allUnderTemp(classify('rm -rf /c/Users/DEVUSE~1/AppData/Local/Temp/claude/s'), 'C:\\proj', roots)).toBe(true)
  expect(allUnderTemp(classify('rm -rf /tmp/x'), 'C:\\proj', roots)).toBe(true)
  expect(allUnderTemp(classify(`rm -rf ${T}\\a C:\\proj\\b`), 'C:\\proj', roots)).toBe(false)
  expect(allUnderTemp(classify('rm -rf build'), 'C:\\proj', roots)).toBe(false)
  expect(allUnderTemp(classify('rm -rf build'), `${T}\\w`, roots)).toBe(true)
  expect(allUnderTemp(classify('git reset --hard'), 'C:\\proj', roots)).toBe(false)
  expect(allUnderTemp(classify('git reset --hard'), `${T}\\repo`, roots)).toBe(true)
  expect(allUnderTemp(classify('xargs rm -rf'), `${T}\\repo`, roots)).toBe(false)
  expect(allUnderTemp([], 'C:\\proj', roots)).toBe(false)
})

test('approvals: once, 5 min, exact command', () => {
  const t0 = 1_000
  const a = addApproval({}, 'rm -rf x', t0)
  expect(hasApproval(a, 'rm -rf x', t0 + 10)).toBe(true)
  expect(hasApproval(a, 'rm -rf y', t0 + 10)).toBe(false)
  expect(hasApproval(a, 'rm -rf x', t0 + APPROVAL_TTL_MS + 1)).toBe(false)
  expect(hasApproval(consumeApproval(a, 'rm -rf x'), 'rm -rf x', t0 + 10)).toBe(false)
})

test('approvalKey: the same delete written differently gives the same key', () => {
  const cwd = 'C:\\proj'
  const key = (cmd: string) => approvalKey(classify(cmd), cwd)
  const base = key('rm -rf blast-probe')
  expect(key('rm -rf blast-probe && ls -d blast-probe 2>&1')).toBe(base)
  expect(key('rm -rf blast-probe; ls -d blast-probe 2>&1')).toBe(base)
  expect(key('rm -rf ./blast-probe')).toBe(base)
  expect(key('rm -rf /c/proj/blast-probe')).toBe(base)
  expect(key('rm -rf blast-probe other')).not.toBe(base)
  expect(key('rm -rf blast-probe; rm -rf other')).not.toBe(base)
  expect(approvalKey(classify('rm -rf blast-probe'), 'C:\\elsewhere')).not.toBe(base)
})

test('formatReason: file and git lists', () => {
  const findings = classify('rm -rf build')
  const sample = Array.from({ length: 10 }, (_, i) => `build/f${i}`)
  const txt = formatReason('rm -rf build', findings, [{ target: 'build', count: 25, capped: false, sample }], null)
  expect(txt).toContain('build: 25 files')
  expect(txt).toContain('… and 15 more')
  const g = gitSummary(Array.from({ length: 12 }, (_, i) => ` M f${i}.ts`).join('\n'))
  expect(g.total).toBe(12)
  expect(g.entries.length).toBe(10)
  const gt = formatReason('git reset --hard', classify('git reset --hard'), [], g)
  expect(gt).toContain('git status: 12 changes')
  expect(formatReason('rm -rf $X', classify('rm -rf $X'), [], null)).toContain('on the safe side')
})

test('classify: repo-wide destructive git commands', () => {
  expect(kinds('git stash drop')).toEqual(['git-stash'])
  expect(kinds('git stash drop stash@{1}')).toEqual(['git-stash'])
  expect(kinds('git stash clear')).toEqual(['git-stash'])
  expect(kinds('git branch -D feat/x')).toEqual(['git-branch-delete'])
  expect(kinds('git branch --delete --force feat/x')).toEqual(['git-branch-delete'])
  expect(kinds('git push --force origin x')).toEqual(['git-push-force'])
  expect(kinds('git push -f')).toEqual(['git-push-force'])
  expect(kinds('git push -uf origin x')).toEqual(['git-push-force'])
  expect(kinds('git push --force-with-lease')).toEqual(['git-push-force'])
  expect(kinds('git push --force-with-lease=main:abc origin main')).toEqual(['git-push-force'])
  expect(kinds('git -C repo stash clear')).toEqual(['git-stash'])
  for (const f of classify('git stash clear; git branch -D x; git push -f')) expect(f.repo).toBe(true)
  for (const c of ['git stash', 'git stash pop', 'git stash list', 'git branch -d x', 'git branch -a', 'git push', 'git push -u origin x', 'git push --follow-tags'])
    expect(kinds(c)).toEqual([])
})

test('approvals: an unresolved target is not kept for 5 min, only for an immediate retry', () => {
  const cwd = 'C:\proj'
  const unresolved = approvalKey(classify('rm -rf $X'), cwd)
  const noTarget = approvalKey(classify('xargs rm -rf'), cwd)
  const resolved = approvalKey(classify('rm -rf build'), cwd)
  expect(isUnresolvedKey(unresolved)).toBe(true)
  expect(isUnresolvedKey(noTarget)).toBe(true)
  expect(isUnresolvedKey(approvalKey(classify('rm -rf build $X'), cwd))).toBe(true)
  expect(isUnresolvedKey(resolved)).toBe(false)
  expect(isUnresolvedKey(approvalKey(classify('git reset --hard'), cwd))).toBe(false)
  const t0 = 1_000
  const a = addApproval({}, unresolved, t0)
  expect(hasApproval(a, unresolved, t0 + 10)).toBe(true)
  expect(RETRY_TTL_MS < APPROVAL_TTL_MS).toBe(true)
  expect(hasApproval(a, unresolved, t0 + RETRY_TTL_MS + 1)).toBe(false)
  expect(hasApproval(addApproval({}, resolved, t0), resolved, t0 + RETRY_TTL_MS + 1)).toBe(true)
  const both = addApproval(addApproval({}, resolved, t0), unresolved, t0)
  const after = dropUnresolved(both)
  expect(hasApproval(after, unresolved, t0 + 10)).toBe(false)
  expect(hasApproval(after, resolved, t0 + 10)).toBe(true)
})

test('joinPath / isAbsolute: backslashes', () => {
  const bs = String.fromCharCode(92)
  expect(joinPath(`C:${bs}proj${bs}`, 'x')).toBe(`C:${bs}proj/x`)
  expect(joinPath(`C:${bs}proj${bs}${bs}/`, 'x')).toBe(`C:${bs}proj/x`)
  expect(joinPath('/tmp/', 'x')).toBe('/tmp/x')
  expect(isAbsolute(`C:${bs}x`)).toBe(true)
  expect(isAbsolute(`${bs}x`)).toBe(true)
  expect(isAbsolute('C:/x')).toBe(true)
  expect(isAbsolute('x/y')).toBe(false)
})
