// blastRadius: gate for destructive Bash/PowerShell commands. Fails closed on guard errors.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import {
  MAX_LISTED, WALK_CAP, addApproval, allUnderTemp, approvalKey, classify, consumeApproval, dropUnresolved, formatReason, gitSummary,
  hasApproval, isAbsolute, isUnresolvedKey, joinPath, pruneApprovals, type Finding, type GitLoss, type Loss,
} from './blastRadiusLib'

type Api = EngineInterface

const TRUSTED_ORIGINS = new Set(['composer', 'bridge', 'sdk'])
const WALK_TIMEOUT_MS = 3_000
const GIT_TIMEOUT_MS = 10_000
const PREVIEW_CHARS = 70
const DENY_ON_ERROR = 'blastRadius: the guard failed; command stopped.'
const POSIX_TMP = '/tmp'

const blast = atom({ plugin: 'blast-radius', key: 'blastRadius' } as const, {
  pending: null as { command: string; key: string; reason: string } | null,
  approvals: {} as Record<string, number>,
})


/** Temp roots: env dirs, /tmp, and the long forms the filesystem resolves them to. */
async function tempRoots($: Api): Promise<string[]> {
  // $.env.get needs literal names so the engine can list what the mod reads
  const dirs = [await $.env.get('TEMP'), await $.env.get('TMP'), await $.env.get('TMPDIR')]
  const roots = [POSIX_TMP]
  for (const dir of dirs) {
    if (!dir) continue
    roots.push(dir)
    try {
      const real = (await $.fs.stat(dir, { resolve: true })).realPath
      if (real) roots.push(real)
    } catch {
      // the env value stays usable as it is
    }
  }
  return roots
}

/** Bounded breadth-first walk: counts files, keeps the first few names. */
async function walk($: Api, target: string, cwd: string): Promise<Loss> {
  const base = isAbsolute(target) ? target : joinPath(cwd, target)
  const deadline = (await $.clock.now()) + WALK_TIMEOUT_MS
  const sample: string[] = []
  let count = 0
  let isCapped = false
  const queue = [base]
  try {
    const first = await $.fs.stat(base)
    if (first.kind === 'file') return { target, count: 1, capped: false, sample: [target] }
    while (queue.length > 0 && !isCapped) {
      const dir = queue.shift() as string
      for (const entry of await $.fs.list(dir)) {
        const path = joinPath(dir, entry.name)
        if (entry.kind === 'dir') queue.push(path)
        else {
          count += 1
          if (sample.length < MAX_LISTED) sample.push(path)
        }
        if (count >= WALK_CAP || (await $.clock.now()) > deadline) isCapped = true
        if (isCapped) break
      }
    }
  } catch {
    // an unreadable or missing target just reports what was seen
  }
  return { target, count, capped: isCapped, sample }
}

async function gitLoss($: Api, cwd: string): Promise<GitLoss | null> {
  try {
    const res = await $.process.run(['git', '-C', cwd, 'status', '--porcelain'], { timeoutMs: GIT_TIMEOUT_MS })
    return res.exitCode === 0 ? gitSummary(res.stdout) : null
  } catch {
    return null
  }
}

async function lossesOf($: Api, findings: readonly Finding[], cwd: string): Promise<{ losses: Loss[]; git: GitLoss | null }> {
  const targets = findings.filter(f => !f.repo).flatMap(f => f.targets).filter(t => !/[*?$%~]/.test(t))
  const losses: Loss[] = []
  for (const t of targets) losses.push(await walk($, t, cwd))
  const git = findings.some(f => f.repo) ? await gitLoss($, cwd) : null
  return { losses, git }
}

/** Returns the deny reason, or null when the command may run. */
async function guard($: Api, command: string): Promise<string | null> {
  const findings = classify(command)
  if (findings.length === 0) return null
  const cwd = await $.session.cwd()
  if (allUnderTemp(findings, cwd, await tempRoots($))) return null
  const key = approvalKey(findings, cwd)
  const now = await $.clock.now()
  const { approvals } = await read($, blast)
  if (hasApproval(approvals, key, now)) {
    await update($, blast, s => ({ ...s, approvals: { ...dropUnresolved(consumeApproval(s.approvals, key)) } }))
    $.ui.toast('blastRadius: running the approved destructive command')
    return null
  }
  const { losses, git } = await lossesOf($, findings, cwd)
  const reason = formatReason(command, findings, losses, git)
  await update($, blast, s => ({ approvals: { ...dropUnresolved(s.approvals) }, pending: { command, key, reason } }))
  return reason
}

async function approve($: Api): Promise<boolean> {
  const { pending } = await read($, blast)
  if (!pending) return false
  const now = await $.clock.now()
  await update($, blast, s => ({ pending: null, approvals: { ...addApproval(pruneApprovals(s.approvals, now), pending.key, now) } }))
  return true
}

const clip = (s: string) => (s.length > PREVIEW_CHARS ? `${s.slice(0, PREVIEW_CHARS)}…` : s)

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'approve-delete', description: 'Approve the stopped destructive command once (5 min; if a target cannot be resolved, only for an immediate retry)' })
    return next(e)
  })

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const deny = await guard($, e.command)
    return deny ? { deny } : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: DENY_ON_ERROR }))

  on('tool.call', { tool: 'PowerShell' }, async ($, e, next) => {
    const deny = await guard($, e.command)
    return deny ? { deny } : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: DENY_ON_ERROR }))

  on('command.run', { command: 'approve-delete' }, async ($, e) => {
    if (!TRUSTED_ORIGINS.has(e.origin.kind)) return { text: 'Only a command typed by the user can approve.' }
    const { pending } = await read($, blast)
    const when = pending && isUnresolvedKey(pending.key) ? 'only on an immediate retry (target not resolved)' : 'within 5 min'
    return { text: (await approve($)) ? `Approved: the stopped command may run once, ${when}; try again.` : 'No destructive command is waiting.' }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const { pending } = await read($, blast)
    if (!pending || e.props.hasSurvey) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    return (
      <Box gap={1}>
        <Text wrap="truncate-end" color="error">{`Destructive command stopped: `}<Text dimColor>{clip(pending.command)}</Text></Text>
        <Button key="go" label="Allow once" onPress={async () => { if (await approve($)) { $.ui.toast('Approved'); void $.prompt.fill({ text: `Approved, run the stopped command again exactly as it was: ${pending.command}`, mode: 'replace' }) } }} />
        <Button key="cancel" label="Cancel" onPress={() => update($, blast, s => ({ ...s, pending: null }))} />
      </Box>
    )
  })
}
