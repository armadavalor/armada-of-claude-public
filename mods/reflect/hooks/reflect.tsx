// reflect: offers to save a user correction as a lesson in docs/LESSONS.md. Never auto-saves.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { findDuplicate, isCorrection, lessonLine, mainWorktree, parseLessons, redact, singleLine, todayIso } from './reflectLib'

type Api = EngineInterface

const LESSONS_REL = 'docs/LESSONS.md'
const GIT_TIMEOUT_MS = 10_000
const PREVIEW_CHARS = 80
const WRITE_ATTEMPTS = 3
const TRUSTED_ORIGINS = new Set(['composer', 'bridge', 'sdk'])
const NO_MEMORY = 'This project has no memory; set it up with /init-memory'
const SECOND_TIME = "This lesson was already recorded (2nd time); consider promoting it to the DON'T section of CLAUDE.md"

const reflect = atom({ plugin: 'reflect', key: 'reflect' } as const, { pending: null as string | null })

/** Main working tree: from a worktree the lesson still goes to the main tree's LESSONS.md, so it is not lost with the worktree. */
async function repoRoot($: Api): Promise<string | null> {
  try {
    const res = await $.process.run(['git', '-C', await $.session.cwd(), 'worktree', 'list', '--porcelain'], { timeoutMs: GIT_TIMEOUT_MS })
    return res.exitCode === 0 ? mainWorktree(res.stdout) : null
  } catch {
    return null
  }
}

async function readText($: Api, path: string): Promise<string | null> {
  try {
    if (!(await $.fs.exists(path))) return null
    const res: unknown = await $.fs.read(path)
    if (typeof res === 'string') return res
    const text = (res as { text?: unknown } | null)?.text
    return typeof text === 'string' ? text : null
  } catch {
    return null
  }
}

/** Appends the lesson; returns the toast to show. */
async function saveLesson($: Api, text: string): Promise<string> {
  const root = await repoRoot($)
  if (!root) return NO_MEMORY
  const path = `${root.replace(/[\\/]+$/, '')}/${LESSONS_REL}`
  const line = lessonLine(todayIso(await $.clock.now()), text)
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
    // version before text: a write by another session in between makes ours miss instead of erasing it
    const version = await $.fs.stat(path).then(s => s.version, () => undefined)
    const doc = await readText($, path)
    if (doc === null) return NO_MEMORY
    const isDuplicate = findDuplicate(parseLessons(doc), singleLine(redact(text))) !== null
    const next = `${doc.replace(/\s*$/, '')}\n${line}\n`
    // a file system that gives no version leaves nothing to condition on: plain write
    const res = version === undefined ? await $.fs.write(path, next) : await $.fs.write(path, next, { ifVersion: version })
    if (!res || res.isSet) return isDuplicate ? SECOND_TIME : 'Lesson saved: docs/LESSONS.md'
  }
  throw new Error('LESSONS.md keeps changing')
}

async function decide($: Api, isSave: boolean): Promise<void> {
  const { pending } = await read($, reflect)
  await update($, reflect, () => ({ pending: null }))
  if (!isSave || !pending) return
  try {
    $.ui.toast(await saveLesson($, pending))
  } catch {
    $.ui.toast('Could not save the lesson')
  }
}

export const register: Register = on => {
  on('prompt.submit', async ($, e, next) => {
    if (TRUSTED_ORIGINS.has(e.origin.kind)) {
      // Each typed prompt replaces the offer: an unanswered one never lingers past the next message.
      const isOffer = !e.text.trimStart().startsWith('/') && isCorrection(e.text)
      await update($, reflect, () => ({ pending: isOffer ? e.text : null }))
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const { pending } = await read($, reflect)
    if (!pending || e.props.hasSurvey) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const mine = (
      <Box key="reflect" gap={1}>
        <Text wrap="truncate-end" color="warning">{`That looked like a correction: save it to this project's LESSONS.md as a lasting rule? `}<Text dimColor>{`"${singleLine(pending, PREVIEW_CHARS)}"`}</Text></Text>
        <Button key="save" label="Save" onPress={() => decide($, true)} />
        <Button key="skip" label="Skip" onPress={() => decide($, false)} />
      </Box>
    )
    // AbovePrompt is one band: stack under/over the other mods' rows instead of hiding them.
    const below = await next(e)
    return below ? <Box flexDirection="column">{mine}{below}</Box> : mine
  })
}
