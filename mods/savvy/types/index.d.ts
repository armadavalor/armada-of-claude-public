export type SavvyAgent = {
  id: string
  description: string
  type: string
  model: string
  startedAt: number
  status: 'running' | 'done' | 'failed'
  tokens: number
}

declare module 'claude-code' {
  interface PluginState {
    'savvy': {
      savvy: SavvyAgent[]
    }
  }
}
