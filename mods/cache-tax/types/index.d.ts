export type CacheState = {
  lastTurnAt: number
  tokens: number
  warnedAt: number
  tick: number
  /** Keep-warm switch; lasts for this session only. */
  keepWarm: boolean
  /** Automatic refreshes sent since the last real turn. */
  pings: number
  /** A refresh was sent and its turn has not finished yet. */
  pingPending: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'cache-tax': {
      cacheTax: CacheState
    }
  }
}
