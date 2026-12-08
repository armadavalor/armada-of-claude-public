export type FoldState = boolean

declare module 'claude-code' {
  interface PluginState {
    'ponytail-fold': { isOpen: FoldState }
  }
}
