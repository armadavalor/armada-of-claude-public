export type Durum = 'BEKLE' | 'YAVAS' | 'SENDE' | 'CALIS'

export type Rutin = { ad: string; istem: string; an?: string; gunluk?: string }

export type BekciDurum = { ardisik: number; arizada: boolean; sonBildirim?: number }

export type Olay = { at: number; text: string }

export type BekciSonuc = { ad: string; isOk: boolean; at: number; ozet: string }

export type KovanView = {
  durum: Durum
  sebep: string
  bant: string
  olaylar: Olay[]
  siradaki: string[]
  bekci: BekciSonuc[]
  hasConfig: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'kovan': {
      view: KovanView
      paneOpen: boolean
    }
  }
}
