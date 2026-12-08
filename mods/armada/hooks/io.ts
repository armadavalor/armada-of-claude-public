// Shared host IO (process, fs, env) for register.tsx and denetimIo.ts. Never throws.
import type { EngineInterface } from 'claude-code'

export type Api = EngineInterface
/** `err` and `exitCode` are extra detail; a run that threw has exitCode -1. */
export type RunResult = { ok: boolean; out: string; err: string; exitCode: number }
export type HafizaRun = { ok: true; exitCode: number; out: string } | { ok: false; reason: string }

const HAFIZA_TIMEOUT_MS = 60_000
const HAFIZA_OUT_CHARS = 6_000

export async function run($: Api, argv: string[], timeoutMs: number): Promise<RunResult> {
  try {
    const res = await $.process.run(argv, { timeoutMs })
    return { ok: res.exitCode === 0, out: res.stdout.trim(), err: res.stderr.trim(), exitCode: res.exitCode }
  } catch {
    return { ok: false, out: '', err: '', exitCode: -1 }
  }
}

export const joinPath = (root: string, rel: string) => `${root.replace(/[\\/]+$/, '')}/${rel}`

export async function readText($: Api, path: string): Promise<string | null> {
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

export async function fileExists($: Api, path: string): Promise<boolean> {
  try {
    return await $.fs.exists(path)
  } catch {
    return false
  }
}

/** Claude's config folder: $CLAUDE_CONFIG_DIR, else ~/.claude; '' when neither is known. */
export async function configDir($: Api): Promise<string> {
  const config = await $.env.get('CLAUDE_CONFIG_DIR')
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
  return config || (home ? joinPath(home, '.claude') : '')
}

/** Tempo switch: this file present = tempo/FREN off. statusline-pace.ps1, kovan and cache-tax read the same file. */
export const TEMPO_FLAG = 'armada/tempo-kapali'

export async function tempoFlagPath($: Api): Promise<string> {
  const dir = await configDir($)
  return dir && joinPath(dir, TEMPO_FLAG)
}

export async function isTempoOff($: Api): Promise<boolean> {
  const path = await tempoFlagPath($)
  return path !== '' && (await fileExists($, path))
}

/** hafiza.ps1 as install.ps1 lays it: <config dir>/hafiza. */
async function hafizaScript($: Api): Promise<string | null> {
  const dir = await configDir($)
  const path = dir && joinPath(dir, 'hafiza/hafiza.ps1')
  return path && (await fileExists($, path)) ? path : null
}

export async function runHafiza($: Api, args: string[]): Promise<HafizaRun> {
  const script = await hafizaScript($)
  if (!script) return { ok: false, reason: 'hafiza.ps1 yok: kit klasöründe install.ps1 çalıştır' }
  try {
    const argv = ['pwsh', '-NoProfile', '-NonInteractive', '-File', script, ...args]
    const res = await $.process.run(argv, { timeoutMs: HAFIZA_TIMEOUT_MS })
    const out = (res.stdout.trim() || res.stderr.trim()).slice(0, HAFIZA_OUT_CHARS)
    return { ok: true, exitCode: res.exitCode, out }
  } catch {
    return { ok: false, reason: 'pwsh (PowerShell 7) bulunamadı ya da zaman aşımı' }
  }
}
