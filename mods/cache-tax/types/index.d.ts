export type CacheState = {
  lastTurnAt: number
  tokens: number
  warnedAt: number
  tick: number
  /** Sıcak tut anahtarı ($.store'dan yüklenir, oturumlar arası kalır). */
  keepWarm: boolean
  /** Son gerçek turdan beri gönderilen otomatik tazeleme sayısı. */
  pings: number
  /** Tazeleme gönderildi, turu henüz bitmedi. */
  pingPending: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'cache-tax': {
      cacheTax: CacheState
    }
  }
}
