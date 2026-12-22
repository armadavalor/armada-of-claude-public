#!/usr/bin/env node
// llm-council: the non-Claude members, called by the mod through $.process.run (the mod has no Node).
//   node member.mjs detect                 -> {"codex":{...},"local":{...}} on stdout
//   node member.mjs models                 -> {"codex":[{"slug","levels"}]} (listed, strongest first)
//   node member.mjs ask codex <model> [effort] (prompt on stdin) -> reply on stdout
//   node member.mjs ask ollama <model>     (prompt on stdin) -> reply on stdout
// Errors go to stderr with a non-zero exit; the mod then drops the member.
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const OLLAMA = 'http://127.0.0.1:11434'
const OLLAMA_START_WAIT_MS = 15000
const CODEX_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const CODEX_JS = join(process.env.APPDATA ?? '', 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
const STOP_POLL_MS = 1000
// read-only still lets Codex read the whole disk; the empty cwd and this line keep it to the prompt
const NO_FILES = 'You are a council member. Do not read files, list directories, or run commands or tools; answer the prompt below with text only.'

export const sealPrompt = prompt => `${NO_FILES}

${prompt}`

let codexChild = null

const readStdin = async () => {
  const chunks = []
  for await (const c of process.stdin) chunks.push(c)
  return Buffer.concat(chunks).toString('utf8')
}

/** A user-scope env var the running process may not have yet (set after the desktop app started). */
function userEnv(name) {
  if (process.env[name]) return process.env[name]
  if (process.platform !== 'win32') return undefined
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Environment', '/v', name], { encoding: 'utf8' })
    return out.match(new RegExp(`${name}\\s+REG_\\w+\\s+(.+)`))?.[1]?.trim()
  } catch {
    return undefined
  }
}

// Listed ("list" visibility) codex models by the CLI's own priority order, strongest first.
export function listCodexModels(cache) {
  return (cache?.models ?? [])
    .filter(m => m.visibility === 'list')
    .sort((a, b) => a.priority - b.priority)
    .map(m => ({ slug: m.slug, levels: (m.supported_reasoning_levels ?? []).map(l => l.effort) }))
}

export const pickCodexModel = cache => listCodexModels(cache)[0]?.slug ?? null

const readCodexCache = () => JSON.parse(readFileSync(join(homedir(), '.codex', 'models_cache.json'), 'utf8'))

// Strongest local model = most parameters among models that complete text (embedders skipped).
export function pickLocalModel(tags) {
  const params = m => parseFloat(String(m.details?.parameter_size ?? '0').replace(/[^\d.]/g, '')) || 0
  const usable = (tags?.models ?? []).filter(m => !m.capabilities || m.capabilities.includes('completion'))
  return usable.sort((a, b) => params(b) - params(a) || b.size - a.size)[0]?.name ?? null
}

async function ollamaTags() {
  const r = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(3000) })
  return r.json()
}

async function ensureOllama() {
  try {
    return await ollamaTags()
  } catch {
    const exe = [join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama', 'ollama.exe'), 'ollama'].find(p => p === 'ollama' || existsSync(p))
    const models = userEnv('OLLAMA_MODELS')
    const child = spawn(exe, ['serve'], { detached: true, stdio: 'ignore', env: { ...process.env, ...(models ? { OLLAMA_MODELS: models } : {}) } })
    child.on('error', () => undefined)
    child.unref()
    const until = Date.now() + OLLAMA_START_WAIT_MS
    while (Date.now() < until) {
      await new Promise(r => setTimeout(r, 1000))
      try {
        return await ollamaTags()
      } catch { /* not up yet */ }
    }
    return null
  }
}

async function detect() {
  let codex = { available: false, model: null, reason: 'no codex CLI' }
  if (existsSync(CODEX_JS)) {
    try {
      const model = pickCodexModel(readCodexCache())
      codex = model ? { available: true, model } : { available: false, model: null, reason: 'codex model list is empty' }
    } catch {
      codex = { available: false, model: null, reason: 'could not read the codex model list' }
    }
  }
  const tags = await ensureOllama()
  const model = tags ? pickLocalModel(tags) : null
  const local = model ? { available: true, model, runtime: 'ollama' } : { available: false, model: null, reason: 'no local model' }
  return { codex, local }
}

/** Kills the child and what it started: on Windows killing node alone would leave codex.exe running. */
function killTree(child) {
  if (!child?.pid) return
  if (process.platform !== 'win32') return void child.kill('SIGTERM')
  try {
    execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } catch { /* already gone */ }
}

/** /council stop writes the stop file; the runner then kills its model and exits non-zero. */
function watchStop(file) {
  if (!file) return
  setInterval(() => {
    if (!existsSync(file)) return
    killTree(codexChild)
    process.stderr.write('stopped')
    process.exit(1)
  }, STOP_POLL_MS).unref()
}

function askCodex(model, prompt, effort = 'high') {
  if (!CODEX_EFFORTS.includes(effort)) throw new Error(`invalid effort: ${effort}`)
  const dir = mkdtempSync(join(tmpdir(), 'council-codex-'))
  const out = join(dir, 'reply.md')
  process.once('exit', () => rmSync(dir, { recursive: true, force: true }))
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CODEX_JS, 'exec', '-m', model, '-c', `model_reasoning_effort=${effort}`, '--skip-git-repo-check', '-s', 'read-only', '-C', dir, '--ephemeral', '-o', out, '-'], { cwd: dir, stdio: ['pipe', 'ignore', 'pipe'] })
    codexChild = child
    let err = ''
    child.stderr.on('data', d => { err += d })
    child.on('error', reject)
    child.on('close', code => {
      try {
        if (code !== 0 || !existsSync(out)) return reject(new Error(`codex exit code ${code}: ${err.slice(-300)}`))
        resolve(readFileSync(out, 'utf8'))
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    })
    child.stdin.end(sealPrompt(prompt))
  })
}

async function askOllama(model, prompt) {
  if (!(await ensureOllama())) throw new Error('ollama is not running')
  const r = await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model, prompt, stream: false, think: false }) })
  if (!r.ok) throw new Error(`ollama ${r.status}: ${(await r.text()).slice(0, 200)}`)
  return (await r.json()).response
}

async function main() {
  const [cmd, kind, model, effort] = process.argv.slice(2)
  if (cmd === 'detect') return process.stdout.write(JSON.stringify(await detect()))
  if (cmd === 'models') return process.stdout.write(JSON.stringify({ codex: existsSync(CODEX_JS) ? listCodexModels(readCodexCache()) : [] }))
  if (cmd !== 'ask' || !model) throw new Error('usage: member.mjs detect | models | ask <codex|ollama> <model> [effort]')
  watchStop(process.env.COUNCIL_STOP)
  const prompt = await readStdin()
  const reply = kind === 'codex' ? await askCodex(model, prompt, effort) : kind === 'ollama' ? await askOllama(model, prompt) : null
  if (reply == null) throw new Error(`unknown member type: ${kind}`)
  if (!reply.trim()) throw new Error('empty reply')
  process.stdout.write(reply)
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replaceAll('\\', '/').split('/').pop())) {
  main().catch(e => {
    process.stderr.write(String(e?.message ?? e))
    process.exit(1)
  })
}
