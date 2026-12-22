export type Kind =
  | 'rm' | 'rmdir' | 'remove-item' | 'git-clean' | 'git-reset' | 'git-restore' | 'git-stash' | 'git-branch-delete' | 'git-push-force'
  | 'find-delete'
/** repo=true: affects the git repository in the working directory (no target path). */
export type Finding = { kind: Kind; targets: string[]; repo: boolean }

export const APPROVAL_TTL_MS = 5 * 60_000
/** Approval with an unresolved target: only for an immediate retry. */
export const RETRY_TTL_MS = 60_000
export const MAX_LISTED = 10
export const WALK_CAP = 2000
const MAX_CMD_CHARS = 200
const MAX_DEPTH = 3

const KIND_LABEL: Record<Kind, string> = {
  rm: 'recursive rm',
  rmdir: 'rmdir/rd/del /s bulk delete',
  'remove-item': 'Remove-Item -Recurse',
  'git-clean': 'git clean (deletes untracked files)',
  'git-reset': 'git reset --hard (uncommitted changes are lost)',
  'git-restore': 'git checkout/restore . (working tree changes are reverted)',
  'git-stash': 'git stash drop/clear (stashed changes are lost)',
  'git-branch-delete': 'git branch -D (deletes an unmerged branch)',
  'git-push-force': 'git push --force (rewrites remote history)',
  'find-delete': 'find -delete',
}
export const describeKinds = (fs: readonly Finding[]): string =>
  [...new Set(fs.map(f => KIND_LABEL[f.kind]))].join(', ')

/* ---------- parsing ---------- */

const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'pwsh', 'powershell', 'cmd', 'eval'])
const PREFIXES = new Set(['sudo', 'env', 'time', 'nohup', 'command', 'exec', 'xargs', 'timeout', 'nice', 'call', 'start'])
const RM_NAMES = new Set(['rm'])
const PS_REMOVE = new Set(['remove-item', 'ri'])
const WIN_DEL = new Set(['rmdir', 'rd', 'del', 'erase'])
const PS_RECURSE = /^-r(e(c(u(r(se?)?)?)?)?)?(:\$?true)?$/i
const PS_VALUE_FLAGS = /^-(include|exclude|filter|credential|stream)$/i

export const tokenize = (seg: string): string[] => {
  const out: string[] = []
  let cur = ''
  let quote = ''
  let has = false
  for (const ch of seg) {
    if (quote) {
      if (ch === quote) quote = ''
      else cur += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
      has = true
    } else if (/\s/.test(ch)) {
      if (cur || has) out.push(cur)
      cur = ''
      has = false
    } else cur += ch
  }
  if (cur || has) out.push(cur)
  return out
}

const HEREDOC_OP = /(?<!<)<<(-?)\s*(?:'([^']+)'|"([^"]+)"|([A-Za-z_][\w.-]*))/g

/** Drops heredoc bodies (up to the terminator line); the line with the operator stays. */
export const stripHeredocs = (cmd: string): string => {
  const out: string[] = []
  const pending: { word: string; dash: boolean }[] = []
  for (const line of cmd.split('\n')) {
    const next = pending[0]
    if (next) {
      const l = line.replace(/\r$/, '')
      if ((next.dash ? l.replace(/^\t+/, '') : l) === next.word) pending.shift()
      continue
    }
    out.push(line)
    for (const m of line.matchAll(HEREDOC_OP)) {
      const word = m[2] ?? m[3] ?? m[4]
      if (word) pending.push({ word, dash: m[1] === '-' })
    }
  }
  return out.join('\n')
}

export const splitSegments = (cmd: string): string[] =>
  stripHeredocs(cmd).replace(/\$\(|`/g, ';').split(/&&|\|\||[;|\n]/).map(s => s.trim()).filter(Boolean)

const baseName = (tok: string): string =>
  (tok.split(/[\\/]/).pop() ?? '').toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, '')

const isRedirect = (t: string) => /^\d*[<>]/.test(t)

const unixRecursive = (args: readonly string[]): boolean =>
  args.some(a => {
    if (a === '--recursive') return true
    if (!/^-[A-Za-z]+$/.test(a)) return false
    if (PS_RECURSE.test(a)) return true
    if (/^-[A-Z][a-z]{2,}$/.test(a)) return false
    return /[rR]/.test(a)
  })

const positional = (args: readonly string[]): string[] => args.filter(a => !a.startsWith('-') && !isRedirect(a))

const psTargets = (args: readonly string[]): string[] => {
  const out: string[] = []
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i] ?? ''
    if (/^-(literal)?path$/i.test(a)) {
      const next = args[i + 1]
      if (next !== undefined) out.push(next)
      i += 1
    } else if (PS_VALUE_FLAGS.test(a)) i += 1
    else if (!a.startsWith('-') && !isRedirect(a)) out.push(a)
  }
  return out
}

const winSwitchLetters = (a: string): string | null => (/^(\/[a-zA-Z?])+$/.test(a) ? a.replace(/\//g, '').toLowerCase() : null)

const winDelFinding = (args: readonly string[]): Finding | null => {
  const sw = args.some(a => winSwitchLetters(a)?.includes('s'))
  const ps = args.some(a => PS_RECURSE.test(a) && !/:\$?false$/i.test(a))
  if (!sw && !ps) return null
  const targets = ps ? psTargets(args) : args.filter(a => winSwitchLetters(a) === null && !a.startsWith('-'))
  return { kind: 'rmdir', targets, repo: false }
}

const GIT_VALUE_GLOBALS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace'])

const gitSub = (args: readonly string[]): { sub: string; rest: string[] } | null => {
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i] ?? ''
    if (GIT_VALUE_GLOBALS.has(a)) i += 1
    else if (!a.startsWith('-')) return { sub: a.toLowerCase(), rest: args.slice(i + 1) }
  }
  return null
}

const shortLetters = (rest: readonly string[]): string =>
  rest.filter(a => /^-[A-Za-z]+$/.test(a)).map(a => a.slice(1)).join('')

const gitClean = (rest: readonly string[]): boolean => {
  const letters = shortLetters(rest)
  if (letters.includes('n') || rest.includes('--dry-run')) return false
  const force = letters.includes('f') || rest.includes('--force')
  return force && /[dxX]/.test(letters)
}

const gitRestore = (sub: string, rest: readonly string[]): boolean => {
  if (!rest.includes('.')) return false
  if (sub === 'checkout') return true
  const stagedOnly = rest.includes('--staged') && !rest.includes('--worktree') && !rest.includes('-W')
  return !stagedOnly
}

const gitStash = (rest: readonly string[]): boolean => rest[0] === 'drop' || rest[0] === 'clear'

const gitBranchForceDelete = (rest: readonly string[]): boolean => {
  const letters = shortLetters(rest)
  const del = letters.includes('d') || rest.includes('--delete')
  const force = letters.includes('f') || rest.includes('--force')
  return letters.includes('D') || (del && force)
}

const gitPushForce = (rest: readonly string[]): boolean =>
  shortLetters(rest).includes('f') || rest.some(a => a === '--force' || /^--force-with-lease(=|$)/.test(a))

const gitFinding = (args: readonly string[]): Finding | null => {
  const g = gitSub(args)
  if (!g) return null
  const repo = (kind: Kind): Finding => ({ kind, targets: [], repo: true })
  if (g.sub === 'clean' && gitClean(g.rest)) return repo('git-clean')
  if (g.sub === 'reset' && g.rest.includes('--hard')) return repo('git-reset')
  if ((g.sub === 'checkout' || g.sub === 'restore') && gitRestore(g.sub, g.rest)) return repo('git-restore')
  if (g.sub === 'stash' && gitStash(g.rest)) return repo('git-stash')
  if (g.sub === 'branch' && gitBranchForceDelete(g.rest)) return repo('git-branch-delete')
  if (g.sub === 'push' && gitPushForce(g.rest)) return repo('git-push-force')
  return null
}

const findFinding = (args: readonly string[]): Finding | null => {
  if (!args.includes('-delete')) return null
  const stop = args.findIndex(a => a.startsWith('-') || a === '(' || a === '!')
  const paths = (stop < 0 ? args : args.slice(0, stop)).filter(Boolean)
  return { kind: 'find-delete', targets: paths.length ? paths : ['.'], repo: false }
}

/** Drops the wrapper's own leading options (sudo -n, timeout 5, env A=1); the wrapped command's flags stay. */
const dropPrefixArgs = (name: string, args: readonly string[]): string[] => {
  let i = 0
  while (i < args.length) {
    const a = args[i] ?? ''
    const isOwn = a.startsWith('-') || (name === 'timeout' && /^\d/.test(a)) || (name === 'env' && /^\w+=/.test(a))
    if (!isOwn) break
    i += 1
  }
  return args.slice(i)
}

const analyzeTokens = (tokens: readonly string[], depth: number): Finding[] => {
  const start = tokens.findIndex(t => !/^\w+=/.test(t) && t !== '(' && t !== '{')
  if (start < 0 || depth > MAX_DEPTH) return []
  const name = baseName((tokens[start] ?? '').replace(/^[({]+/, ''))
  const args = tokens.slice(start + 1)
  if (SHELLS.has(name)) return analyzeScripts(args, depth)
  if (PREFIXES.has(name)) return analyzeTokens(dropPrefixArgs(name, args), depth + 1)
  const one = singleFinding(name, args)
  return one ? [one] : []
}

const singleFinding = (name: string, args: readonly string[]): Finding | null => {
  if (RM_NAMES.has(name)) return unixRecursive(args) ? { kind: 'rm', targets: psOrPos(args), repo: false } : null
  if (PS_REMOVE.has(name)) return args.some(a => PS_RECURSE.test(a) && !/:\$?false$/i.test(a)) ? { kind: 'remove-item', targets: psTargets(args), repo: false } : null
  if (WIN_DEL.has(name)) return winDelFinding(args)
  if (name === 'git') return gitFinding(args)
  if (name === 'find') return findFinding(args)
  return null
}

const psOrPos = (args: readonly string[]): string[] =>
  args.some(a => /^-(literal)?path$/i.test(a)) ? psTargets(args) : positional(args)

const analyzeScripts = (args: readonly string[], depth: number): Finding[] => {
  const scripts = args.filter(a => !a.startsWith('-') && !/^\/[a-zA-Z]$/.test(a))
  return scripts.flatMap(s => classifyDepth(s, depth + 1))
}

const classifyDepth = (cmd: string, depth: number): Finding[] =>
  splitSegments(cmd).flatMap(seg => analyzeTokens(tokenize(seg), depth))

/** Destructive findings; an empty array means harmless. Errs on the safe side: flags when in doubt. */
export const classify = (cmd: string): Finding[] => classifyDepth(cmd, 0)

/* ---------- path normalization and temp check ---------- */

const isAbs = (raw: string): boolean => /^[a-zA-Z]:[\\/]/.test(raw) || /^[\\/]/.test(raw)
export const isAbsolute = isAbs
/** root + '/' + rel; trailing / and \ separators on root are dropped. */
export const joinPath = (root: string, rel: string): string => `${root.replace(/[\\/]+$/, '')}/${rel}`

/** Normalizes Windows backslashes, MSYS (/c/..) and cygdrive paths, letter case, '.' and '..'. */
export const normalizePath = (raw: string): string => {
  let p = raw.trim().replace(/\\/g, '/')
  const msys = /^\/(?:cygdrive\/)?([a-zA-Z])(?=\/|$)(.*)$/.exec(p)
  if (msys) p = `${msys[1]}:${msys[2] || '/'}`
  const parts: string[] = []
  for (const seg of p.toLowerCase().split('/')) {
    if (seg === '' || seg === '.') continue
    if (seg === '..') parts.pop()
    else parts.push(seg)
  }
  const prefix = p.startsWith('/') ? '/' : ''
  return prefix + parts.join('/')
}

const hasUnresolved = (t: string): boolean => {
  if (/[$%`]/.test(t) || t.startsWith('~')) return true
  const segs = t.split(/[\\/]/)
  return segs.slice(0, -1).some(s => /[*?[]/.test(s))
}

/** Turns a target into an absolute normalized path; null when a variable or wildcard keeps it from being resolved. */
export const resolveTarget = (target: string, cwd: string): string | null => {
  if (!target || hasUnresolved(target)) return null
  return normalizePath(isAbs(target) ? target : `${cwd}/${target}`)
}

const shortMatch = (short: string, long: string): boolean => {
  const m = /^(.+)~\d+$/.exec(short)
  return m !== null && long.replace(/[ .]/g, '').startsWith(m[1] ?? '\0')
}
const segMatch = (a: string, b: string): boolean => a === b || shortMatch(a, b) || shortMatch(b, a)

/** Whether path is strictly below root (8.3 short names match approximately). */
export const isUnderRoot = (path: string, root: string): boolean => {
  const ps = normalizePath(path).split('/').filter(Boolean)
  const rs = normalizePath(root).split('/').filter(Boolean)
  const sameRoot = normalizePath(path).startsWith('/') === normalizePath(root).startsWith('/')
  if (!sameRoot || rs.length === 0 || ps.length <= rs.length) return false
  return rs.every((seg, i) => segMatch(ps[i] ?? '', seg))
}

/** True when the targets of every finding are below the temp roots. For git findings the target is cwd. */
export const allUnderTemp = (findings: readonly Finding[], cwd: string, roots: readonly string[]): boolean => {
  if (findings.length === 0 || roots.length === 0) return false
  return findings.every(f => {
    const targets = f.repo ? [cwd] : f.targets
    if (targets.length === 0) return false
    return targets.every(t => {
      const r = resolveTarget(t, cwd)
      return r !== null && roots.some(root => isUnderRoot(r, root))
    })
  })
}

/* ---------- one-time approval ---------- */

export type Approvals = Readonly<Record<string, number>>

/** Approval key: what gets deleted (kind + resolved targets), not the command text. */
export const approvalKey = (findings: readonly Finding[], cwd: string): string =>
  findings
    .map(f => (f.repo ? `${f.kind}@${normalizePath(cwd)}` : `${f.kind}:${f.targets.map(t => resolveTarget(t, cwd) ?? `?${t}`).sort().join('|')}`))
    .sort()
    .join('\n')

/** Whether the key holds a finding with an unresolved target (?$X) or no target (xargs rm -rf). */
export const isUnresolvedKey = (key: string): boolean =>
  key.split('\n').some(line => {
    if (/^[\w-]+@/.test(line)) return false
    const targets = line.slice(line.indexOf(':') + 1).split('|')
    return targets.some(t => t === '' || t.startsWith('?'))
  })

const ttlOf = (key: string): number => (isUnresolvedKey(key) ? RETRY_TTL_MS : APPROVAL_TTL_MS)

export const addApproval = (a: Approvals, cmd: string, now: number): Approvals => ({ ...pruneApprovals(a, now), [cmd]: now + ttlOf(cmd) })
/** Another destructive command drops unresolved approvals: they hold only for an immediate retry. */
export const dropUnresolved = (a: Approvals): Approvals =>
  Object.fromEntries(Object.entries(a).filter(([k]) => !isUnresolvedKey(k)))
export const pruneApprovals = (a: Approvals, now: number): Approvals =>
  Object.fromEntries(Object.entries(a).filter(([, exp]) => exp > now))
export const hasApproval = (a: Approvals, cmd: string, now: number): boolean => (a[cmd] ?? 0) > now
/** One-time: drops the approval that was used. */
export const consumeApproval = (a: Approvals, cmd: string): Approvals =>
  Object.fromEntries(Object.entries(a).filter(([k]) => k !== cmd))

/* ---------- reason text ---------- */

export type Loss = { target: string; count: number; capped: boolean; sample: string[] }
export type GitLoss = { entries: string[]; total: number }

export const gitSummary = (porcelain: string): GitLoss => {
  const entries = porcelain.split(/\r?\n/).filter(l => l.trim())
  return { entries: entries.slice(0, MAX_LISTED), total: entries.length }
}

const lossLines = (l: Loss): string[] => {
  const n = l.capped ? `${l.count}+ files (count limit ${WALK_CAP})` : `${l.count} file${l.count === 1 ? '' : 's'}`
  const extra = l.count > l.sample.length ? [`  … and ${l.count - l.sample.length}${l.capped ? '+' : ''} more`] : []
  return [`- ${l.target}: ${n}`, ...l.sample.map(s => `  ${s}`), ...extra]
}

export const formatReason = (cmd: string, findings: readonly Finding[], losses: readonly Loss[], git: GitLoss | null): string => {
  const head = cmd.length > MAX_CMD_CHARS ? `${cmd.slice(0, MAX_CMD_CHARS)}…` : cmd
  const lines = [`Destructive command stopped: ${head}`, `Kind: ${describeKinds(findings)}`]
  if (losses.length) lines.push('Would be lost:', ...losses.flatMap(lossLines))
  if (git) {
    const more = git.total > git.entries.length ? [`  … and ${git.total - git.entries.length} more`] : []
    lines.push(`git status: ${git.total} change${git.total === 1 ? '' : 's'}`, ...git.entries.map(e => `  ${e}`), ...more)
  }
  if (!losses.length && !git) lines.push('Could not tell what is affected (target not resolved); stopped to be on the safe side.')
  lines.push('To approve: "Allow once" in the band above the prompt, or /approve-delete.')
  return lines.join('\n')
}
