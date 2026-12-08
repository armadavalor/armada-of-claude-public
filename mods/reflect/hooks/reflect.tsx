// reflect: offers to save a user correction as a lesson in docs/DERSLER.md. Never auto-saves.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { findDuplicate, isCorrection, lessonLine, mainWorktree, parseLessons, redact, singleLine, todayIso } from './reflectLib'

type Api = EngineInterface

const LESSONS_REL = 'docs/DERSLER.md'
const GIT_TIMEOUT_MS = 10_000
const PREVIEW_CHARS = 80
const TRUSTED_ORIGINS = new Set(['composer', 'bridge', 'sdk'])
const NO_MEMORY = 'Bu projede hafıza yok — /kur ile kur'
const SECOND_TIME = 'Bu ders daha önce de kayıtlı (2. kez) — CLAUDE.md YAPMA bölümüne terfi ettirmeyi düşün'

const reflect = atom({ plugin: 'reflect', key: 'reflect' } as const, { pending: null as string | null })

/** Ana çalışma ağacı: worktree'deyken de ders ana ağacın DERSLER.md'sine gider (worktree silinince kaybolmasın). */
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
  const doc = await readText($, path)
  if (doc === null) return NO_MEMORY
  const isDuplicate = findDuplicate(parseLessons(doc), singleLine(redact(text))) !== null
  const line = lessonLine(todayIso(await $.clock.now()), text)
  await $.fs.write(path, `${doc.replace(/\s*$/, '')}\n${line}\n`)
  return isDuplicate ? SECOND_TIME : 'Ders kaydedildi: docs/DERSLER.md'
}

async function decide($: Api, isSave: boolean): Promise<void> {
  const { pending } = await read($, reflect)
  await update($, reflect, () => ({ pending: null }))
  if (!isSave || !pending) return
  try {
    $.ui.toast(await saveLesson($, pending))
  } catch {
    $.ui.toast('Ders kaydedilemedi')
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
        <Text wrap="truncate-end" color="warning">{`Düzeltme gibi göründü: bu projenin DERSLER.md'sine kalıcı kural olarak yazayım mı? `}<Text dimColor>{`"${singleLine(pending, PREVIEW_CHARS)}"`}</Text></Text>
        <Button key="save" label="Kaydet" onPress={() => decide($, true)} />
        <Button key="skip" label="Geç" onPress={() => decide($, false)} />
      </Box>
    )
    // AbovePrompt is one band: stack under/over the other mods' rows instead of hiding them.
    const below = await next(e)
    return below ? <Box flexDirection="column">{mine}{below}</Box> : mine
  })
}
