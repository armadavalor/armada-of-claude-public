/** WAIT: quota nearly spent. SLOW: over tempo or no quota reading. USER: the user is in the session. WORK: free to run. */
export type Status = 'WAIT' | 'SLOW' | 'USER' | 'WORK'

/** `at`: once, local `YYYY-MM-DDTHH:MM`. `daily`: every day at `HH:MM`. */
export type Routine = { name: string; prompt: string; at?: string; daily?: string }

export type WatchdogState = { failures: number; isFailing: boolean; lastNotifiedAt?: number }

export type HiveEvent = { at: number; text: string }

export type WatchdogResult = { name: string; isOk: boolean; at: number; summary: string }

export type HiveView = {
  status: Status
  reason: string
  band: string
  events: HiveEvent[]
  upcoming: string[]
  watchdog: WatchdogResult[]
  hasConfig: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'hive': {
      view: HiveView
      paneOpen: boolean
    }
  }
}
