export type Disk = { name: string; usedPct: number; freeGb: number }

export type Gpu = { name: string; utilPct: number; vramUsedMb: number; vramTotalMb: number; tempC: number }

export type HwSample = {
  host: string
  at: number
  cpuPct: number
  ramUsedGb: number
  ramTotalGb: number
  disks: Disk[]
}

export type HwState = {
  sample: HwSample | null
  gpu: Gpu | null
  /** Last N percentages per series, oldest first. */
  history: { cpu: number[]; ram: number[]; gpu: number[] }
  error: string | null
  /** nvidia-smi could not start or ended without a reading. */
  gpuMissing?: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'hardware': {
      hw: HwState
      paneOpen: boolean
    }
  }
}
