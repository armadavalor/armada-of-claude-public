export type BlastState = { pending: { command: string; key: string; reason: string } | null; approvals: Record<string, number> }

declare module 'claude-code' {
  interface PluginState {
    'blast-radius': {
      blastRadius: BlastState
    }
  }
}
