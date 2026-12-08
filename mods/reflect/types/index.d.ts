export type ReflectState = { pending: string | null }

declare module 'claude-code' {
  interface PluginState {
    'reflect': {
      reflect: ReflectState
    }
  }
}
