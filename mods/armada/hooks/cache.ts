// Last known values shared by every session through $.store: drawn at once, read again only when old or asked for.
import type { Api } from './io'

export type Entry<T> = { readonly at: number; readonly value: T }

export type Source<T> = {
  readonly key: string
  readonly isFresh: (entry: Entry<T>, now: number) => boolean
  /** False for a stored value that no longer describes this machine (other day, other project list): never drawn. */
  readonly canShow?: (value: T) => boolean
  /** The expensive read; null keeps the last value. */
  readonly load: () => Promise<T | null>
  readonly show: (value: T) => Promise<void>
  /** Set for a very slow read: other sessions leave it to the one that started it for this long. */
  readonly leaseMs?: number
}

const CACHE_PREFIX = 'cache:'
const LEASE_PREFIX = 'lease:'

const running = new Map<string, Promise<number>>()
const queued = new Map<string, Promise<number>>()

/** Younger than `ttlMs`; a stamp from the future (clock moved back) counts by its distance, so it cannot stay fresh for good. */
export const isYoung = (at: number, now: number, ttlMs: number): boolean => Math.abs(now - at) < ttlMs

export async function readCache<T>($: Api, key: string): Promise<Entry<T> | null> {
  const raw = (await $.store.get(CACHE_PREFIX + key).catch(() => undefined)) as Entry<T> | undefined
  return raw && typeof raw === 'object' && typeof raw.at === 'number' && raw.value !== undefined ? raw : null
}

async function load<T>($: Api, src: Source<T>, shownAt: number): Promise<number> {
  try {
    const at = await $.clock.now()
    if (src.leaseMs) await $.store.set(LEASE_PREFIX + src.key, at)
    const value = await src.load()
    if (value === null) return shownAt
    // A store that cannot be written must not hide the value just read.
    await $.store.set(CACHE_PREFIX + src.key, { at, value }).catch(() => undefined)
    await src.show(value)
    return at
  } catch {
    return shownAt
  }
}

function start<T>($: Api, src: Source<T>, shownAt: number): Promise<number> {
  const job = load($, src, shownAt).finally(() => running.delete(src.key))
  running.set(src.key, job)
  return job
}

/**
 * Draws the stored value, then reads a new one when it is old or `isForced`. Resolves to when the drawn value was read (0 = none).
 * One read per key at a time: a second caller joins it, a forced one (something just changed) runs once more after it.
 */
export async function refreshCached<T>($: Api, src: Source<T>, isForced = false): Promise<number> {
  const stored = await readCache<T>($, src.key)
  const entry = stored && (src.canShow?.(stored.value) ?? true) ? stored : null
  if (entry) await src.show(entry.value)
  const now = await $.clock.now()
  const shownAt = entry?.at ?? 0
  if (entry && !isForced && src.isFresh(entry, now)) return shownAt
  const lease = src.leaseMs && !running.has(src.key) ? await $.store.get(LEASE_PREFIX + src.key) : null
  if (src.leaseMs && typeof lease === 'number' && isYoung(lease, now, src.leaseMs)) return shownAt
  const current = running.get(src.key)
  if (!current) return start($, src, shownAt)
  if (!isForced) return current
  const next = queued.get(src.key) ?? current.then(() => {
    queued.delete(src.key)
    return start($, src, shownAt)
  })
  queued.set(src.key, next)
  return next
}
