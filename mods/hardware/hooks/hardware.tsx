// hardware: live hardware pane for this machine (CPU, RAM, GPU, VRAM, disks).
// Two long-lived children feed it while the pane is open: a PowerShell loop (CIM
// counters, locale independent) and `nvidia-smi -l`. Closing the pane stops both.
import { atom, read, update } from 'claude-code'
import type { Elements, EngineInterface, Register, RenderSurface } from 'claude-code'

import { EMPTY, barText, gaugeSvg, parseGpu, parseSample, ramPct, sparkSvg, sparkText, takeLines, toneOf, vramPct, withGpu, withSample } from './hardwareLib'

type Api = EngineInterface
type El = Elements[RenderSurface]

const PANE = 'hardware'
const TITLE = 'Armada · Hardware'
const INTERVAL_S = 2
const GAUGE_PX = 150
const SPARK_PX = 120
const ROW_PX = 12
const BAR_CELLS = 18
const SPARK_CELLS = 30
const LABEL_WIDTH = 7

const hw = atom({ plugin: 'hardware', key: 'hw' } as const, EMPTY)
const paneOpen = atom({ plugin: 'hardware', key: 'paneOpen' } as const, false)

// $ErrorActionPreference: a missing counter must not end the loop.
const SAMPLER = [
  "$ErrorActionPreference='SilentlyContinue'",
  'while ($true) {',
  "  $c = (Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter \"Name='_Total'\").PercentProcessorTime",
  '  $o = Get-CimInstance Win32_OperatingSystem',
  "  $d = @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object { @{ n = $_.DeviceID; f = $_.FreeSpace; s = $_.Size } })",
  '  [Console]::Out.WriteLine((@{ host = $env:COMPUTERNAME; cpu = $c; ramFree = $o.FreePhysicalMemory; ramTotal = $o.TotalVisibleMemorySize; disks = $d } | ConvertTo-Json -Compress -Depth 4))',
  `  Start-Sleep -Seconds ${INTERVAL_S}`,
  '}',
].join('\n')
const SAMPLER_ARGV = ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SAMPLER]
const GPU_ARGV = ['nvidia-smi', '--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu', '--format=csv,noheader,nounits', '-l', String(INTERVAL_S)]

// Module variables reset on reload; the children die with the module, so starting over is right.
let isRunning = false

/** Streams one child line by line into `onLine` until the pane closes or the child ends. */
async function follow($: Api, argv: readonly string[], onLine: (line: string) => Promise<void>): Promise<void> {
  let rest = ''
  for await (const { stream, text } of $.process.spawn({ argv })) {
    if (!(await read($, paneOpen))) break
    if (stream !== 'stdout') continue
    const taken = takeLines(rest, text)
    rest = taken.rest
    for (const line of taken.lines) await onLine(line)
  }
}

function startSampling($: Api): void {
  if (isRunning) return
  isRunning = true
  const cpu = follow($, SAMPLER_ARGV, async line => {
    const s = parseSample(line, await $.clock.now())
    if (s) await update($, hw, st => withSample(st, s))
  }).catch(err => update($, hw, st => ({ ...st, error: `the sampler did not start: ${String(err)}` })))
  // No NVIDIA card or driver: one dim "nvidia-smi not found" row instead of GPU rows.
  const gpu = follow($, GPU_ARGV, async line => {
    const g = parseGpu(line)
    if (g) await update($, hw, st => withGpu(st, g))
  })
    .catch(() => undefined)
    .then(async () => {
      if (await read($, paneOpen)) await update($, hw, st => (st.gpu ? st : { ...st, gpuMissing: true }))
    })
  void Promise.all([cpu, gpu]).finally(() => {
    isRunning = false
  })
}

async function openPane($: Api): Promise<void> {
  await update($, paneOpen, () => true)
  await $.ui.open({ id: PANE, title: TITLE })
  startSampling($)
}

const fmt = (n: number) => n.toFixed(1)

function meterRow(el: El, isGraphic: boolean, key: string, label: string, pct: number, detail: string, history?: readonly number[]) {
  const { Box, Text } = el
  const tone = toneOf(pct)
  const Svg = isGraphic && 'Svg' in el ? el.Svg : null
  const pctText = `${Math.round(pct)}%`.padStart(4)
  if (Svg) {
    return (
      <Box key={key} gap={1}>
        <Text bold>{label.padEnd(LABEL_WIDTH)}</Text>
        <Svg source={gaugeSvg(pct, GAUGE_PX, ROW_PX)} alt={`${label} ${Math.round(pct)} percent`} width={GAUGE_PX} height={ROW_PX} />
        <Text bold color={tone}>{pctText}</Text>
        {history ? <Svg source={sparkSvg(history, SPARK_PX, ROW_PX * 2)} alt={`${label} last 2 minutes`} width={SPARK_PX} height={ROW_PX * 2} /> : null}
        <Text dimColor wrap="truncate-end">{detail}</Text>
      </Box>
    )
  }
  return (
    <Text key={key} wrap="truncate-end">
      <Text bold>{label.padEnd(LABEL_WIDTH)}</Text>
      <Text color={tone}>{barText(pct, BAR_CELLS)}</Text>
      <Text bold color={tone}>{` ${pctText} `}</Text>
      {history ? <Text color={tone}>{`${sparkText(history, SPARK_CELLS)} `}</Text> : null}
      <Text dimColor>{detail}</Text>
    </Text>
  )
}

export const register: Register = on => {
  // The pane opens only on /hardware; nothing starts at session start.
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: 'hardware', description: 'Open or close the live hardware panel (CPU, RAM, GPU, disk)' })
    return started
  })

  on('command.run', { command: 'hardware' }, async $ => {
    if (await read($, paneOpen)) {
      await $.ui.close({ id: PANE })
      await update($, paneOpen, () => false)
      return { text: 'Hardware panel closed.' }
    }
    await openPane($)
    return { text: 'Hardware panel opened.' }
  })

  on('ui.close', async ($, e, next) => {
    const result = await next(e)
    if (e.id === PANE) await update($, paneOpen, () => false)
    return result
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const el = $.ui.resolve(e)
    const { Box, Text } = el
    const isGraphic = e.surface !== 'terminal'
    const st = await read($, hw)
    const s = st.sample
    const g = st.gpu
    return (
      <Box flexDirection="column" paddingX={1}>
        <Box justifyContent="space-between">
          <Text bold color="claude">{s?.host ? `${s.host} · live` : 'Hardware · live'}</Text>
          <Text dimColor>{`every ${INTERVAL_S} s · chart: last 2 min`}</Text>
        </Box>
        {st.error ? <Text color="error" wrap="truncate-end">{st.error}</Text> : null}
        {!s ? <Text dimColor>Measuring…</Text> : null}
        {s ? meterRow(el, isGraphic, 'cpu', 'CPU', s.cpuPct, '', st.history.cpu) : null}
        {s ? meterRow(el, isGraphic, 'ram', 'RAM', ramPct(s), `${fmt(s.ramUsedGb)} / ${fmt(s.ramTotalGb)} GB`, st.history.ram) : null}
        {g ? meterRow(el, isGraphic, 'gpu', 'GPU', g.utilPct, `${g.name} · ${g.tempC}°C`, st.history.gpu) : null}
        {!g && st.gpuMissing ? <Text key="gpu-missing" dimColor>GPU: nvidia-smi not found</Text> : null}
        {g ? meterRow(el, isGraphic, 'vram', 'VRAM', vramPct(g), `${fmt(g.vramUsedMb / 1024)} / ${fmt(g.vramTotalMb / 1024)} GB`) : null}
        {s?.disks.map(d => meterRow(el, isGraphic, `disk:${d.name}`, `Disk ${d.name}`, d.usedPct, `${d.freeGb} GB free`))}
      </Box>
    )
  })
}
