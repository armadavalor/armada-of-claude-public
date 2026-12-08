// kovan: 7/24 kota bilen geliştirme düzeni. Vali her dakika kotaya bakar, boşta ve izin
// varsa rutin ya da `kovan: tur` istemi gönderir; bekçi 5 dakikada bir sağlık kontrollerini
// koşar; kapı işçi açmayı sınırlar. Proje kuralları `.claude/kovan.json`; yoksa yalnız vali + bant.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { BekciDurum, BekciSonuc, KovanView, Rutin } from '../types'
import { BEKCI_BOS, baglamKaydi, bantMetni, bekciAdim, isciIzni, turArasiMs, vadesiGelenler, vali } from './kovanLib'
import type { Mod, Pencere, ValiSonuc } from './kovanLib'

type Api = EngineInterface
type Saglik = { ad: string; argv: string[]; zamanAsimiMs?: number }
type Kural = { saglik: Saglik[]; takvim: Rutin[]; ofis?: { urlDosyasi: string }; azamiIsci?: number }

const PANE = 'kovan'
const TITLE = 'Armada · Kovan'
const MIN = 60_000
const KALP_MS = MIN
const BEKCI_MS = 5 * MIN
const KUYRUK_BOS_MS = 30 * MIN
const BAGLAM_DEVIR = 60
const PANEL_OLAY = 10
const OLAY_TAVAN = 200
const GUNLUK_TAVAN = 2000
const SON_SATIR = 20
const ZAMAN_ASIMI_MS = 30_000
const MODLAR: readonly Mod[] = ['normal', 'dur', 'kuru']
const COMPACT_TALIMAT = 'Kovan devri: açık iş (issue, dal, son commit), kovan durumu ve son karar korunsun. docs/DEVIR.md güncel.'

const BOS_VIEW: KovanView = { durum: 'YAVAS', sebep: 'ölçülüyor', bant: 'Kovan ölçülüyor', olaylar: [], siradaki: [], bekci: [], hasConfig: false }
const view = atom({ plugin: 'kovan', key: 'view' } as const, BOS_VIEW)
const paneOpen = atom({ plugin: 'kovan', key: 'paneOpen' } as const, false)

// Modül değişkenleri yeniden yüklemede sıfırlanır; dur/kuru ve yapılan rutinler $.store'da kalır.
let kural: Kural | null = null
let gunlukYolu: string | undefined
let ofisYolu: string | undefined
let sonVali: ValiSonuc | undefined
let sonFiveHour: number | undefined
let lastUserPromptAt: number | undefined
let isBusy = false
let sonTurAt = 0
let sonBaglam: number | undefined
let kuyrukBosAt: number | undefined
let isDevirBekliyor = false
let aktifIssue: string | undefined
let bekciDurum: Record<string, BekciDurum> = {}
let bekciSonuc: BekciSonuc[] = []
const isciler = new Set<string>()
const bitenler = new Set<string>()
const kuruYazildi = new Set<string>()

async function modOku($: Api): Promise<Mod> {
  const m = await $.store.get('mod')
  return MODLAR.includes(m as Mod) ? (m as Mod) : 'normal'
}

function pencere(limits: readonly { kind: string; percentUsed: number; resetsAt?: string }[], kind: string): Pencere | undefined {
  const l = limits.find(x => x.kind === kind)
  if (!l) return undefined
  const t = l.resetsAt ? Date.parse(l.resetsAt) : NaN
  return { pct: l.percentUsed, resetsAt: Number.isNaN(t) ? undefined : t }
}

async function olay($: Api, text: string): Promise<void> {
  const at = await $.clock.now()
  await update($, view, v => ({ ...v, olaylar: [...v.olaylar, { at, text }].slice(-OLAY_TAVAN) }))
  if (!gunlukYolu) return
  const satir = `${new Date(at).toISOString()} ${text.replace(/\n/g, ' | ')}`
  const eski = await $.fs.read(gunlukYolu).catch(() => '')
  await $.fs.write(gunlukYolu, [...eski.split('\n').filter(Boolean), satir].slice(-GUNLUK_TAVAN).join('\n') + '\n').catch(() => undefined)
}

/** İstem gönderir; kuru ya da dur modunda yalnız olay günlüğüne yazar. */
async function gonder($: Api, text: string, mod: Mod): Promise<void> {
  const ilk = text.split('\n')[0]
  if (mod !== 'normal') {
    await olay($, `${mod}: gönderilmedi "${ilk}"`)
    return
  }
  isBusy = true
  await olay($, `istem: ${ilk}`)
  void $.prompt.submit({ text }).catch(err => {
    isBusy = false
    return olay($, `istem gönderilemedi: ${String(err)}`)
  })
}

function rutinEtiketi(r: Rutin): string {
  return r.an ? `${r.ad} · ${r.an.replace('T', ' ')}` : `${r.ad} · her gün ${r.gunluk}`
}

async function gorunumYaz($: Api, v: ValiSonuc, fiveHour: number | undefined, week: number | undefined, mod: Mod): Promise<void> {
  const keys = new Set(await $.store.keys())
  const siradaki = (kural?.takvim ?? []).filter(r => !(r.an && keys.has(`rutin:${r.ad}:${r.an.slice(0, 10)}`))).map(rutinEtiketi)
  const bant = bantMetni(v, fiveHour, week, aktifIssue, isciler.size, mod)
  await update($, view, old => ({ ...old, durum: v.durum, sebep: v.sebep, bant, siradaki, bekci: bekciSonuc, hasConfig: kural !== null }))
}

async function kalp($: Api): Promise<void> {
  const now = await $.clock.now()
  const u = await $.session.usage()
  const fiveHour = pencere(u.rateLimits, 'five_hour')
  const week = pencere(u.rateLimits, 'seven_day')
  const v = vali({ now, fiveHour, week, lastUserPromptAt, tempoKapali: await tempoKapali($) })
  const mod = await modOku($)
  sonVali = v
  sonFiveHour = fiveHour?.pct
  await gorunumYaz($, v, fiveHour?.pct, week?.pct, mod)
  if (!kural || isBusy || mod === 'dur' || v.durum === 'BEKLE' || v.durum === 'SENDE') return

  if (isDevirBekliyor) {
    isDevirBekliyor = false
    if (mod === 'kuru') return olay($, 'kuru: compact yapılmadı')
    await olay($, 'compact')
    await $.session.compact({ instructions: COMPACT_TALIMAT }).catch(err => olay($, `compact olmadı: ${String(err)}`))
    return
  }
  if ((u.context.percent ?? 0) >= BAGLAM_DEVIR) {
    isDevirBekliyor = true
    return gonder($, 'kovan: devir', mod)
  }

  const yapildi = new Set([...(await $.store.keys()), ...kuruYazildi])
  const [vade] = vadesiGelenler(kural.takvim, now, yapildi)
  if (vade) {
    if (mod === 'kuru') kuruYazildi.add(vade.anahtar)
    else await $.store.set(vade.anahtar, now)
    return gonder($, vade.rutin.istem, mod)
  }
  if (now - sonTurAt < turArasiMs(v.durum)) return
  if (kuyrukBosAt !== undefined && now - kuyrukBosAt < KUYRUK_BOS_MS) return
  sonTurAt = now
  const baglam = u.context.percent ?? 0
  await olay($, baglamKaydi(sonBaglam, baglam))
  sonBaglam = baglam
  await gonder($, 'kovan: tur', mod)
}

async function bekciTur($: Api): Promise<void> {
  if (!kural) return
  const kok = await $.session.root()
  for (const k of kural.saglik) {
    let isOk = false
    let cikti = ''
    try {
      const r = await $.process.run(k.argv, { cwd: kok, timeoutMs: k.zamanAsimiMs ?? ZAMAN_ASIMI_MS })
      isOk = r.exitCode === 0
      cikti = `${r.stdout}\n${r.stderr}`
    } catch (err) {
      cikti = String(err)
    }
    const now = await $.clock.now()
    const adim = bekciAdim(bekciDurum[k.ad] ?? BEKCI_BOS, isOk, now)
    bekciDurum = { ...bekciDurum, [k.ad]: adim.durum }
    const ozet = cikti.split('\n').map(s => s.trim()).filter(Boolean).slice(-1)[0] ?? ''
    bekciSonuc = [...bekciSonuc.filter(b => b.ad !== k.ad), { ad: k.ad, isOk, at: now, ozet }]
    if (adim.olay === 'duzeldi') {
      await olay($, `bekçi: ${k.ad} düzeldi`)
      await $.ui.notify(`${k.ad} düzeldi`, { title: 'Kovan bekçi' })
    }
    if (adim.olay !== 'ariza') continue
    await olay($, `bekçi: ${k.ad} arızada`)
    await $.ui.notify(`${k.ad} üst üste düştü`, { title: 'Kovan bekçi' })
    const sonSatirlar = cikti.split('\n').filter(s => s.trim()).slice(-SON_SATIR).join('\n')
    if (sonVali?.durum !== 'SENDE') await gonder($, `kovan: ariza ${k.ad}\n${sonSatirlar}`, await modOku($))
  }
  await update($, view, v => ({ ...v, bekci: bekciSonuc }))
}

function isKural(j: unknown): j is Kural {
  const k = j as Kural
  return !!k && Array.isArray(k.saglik) && Array.isArray(k.takvim)
    && k.saglik.every(s => typeof s.ad === 'string' && Array.isArray(s.argv) && s.argv.every(a => typeof a === 'string'))
    && k.takvim.every(r => typeof r.ad === 'string' && typeof r.istem === 'string')
}

/** Armada tempo düğmesi: <config>/armada/tempo-kapali varsa FREN uygulanmaz (armada io.ts ile eş). */
async function tempoKapali($: Api): Promise<boolean> {
  const config = await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined)
  const home = config ? undefined : ((await $.env.get('USERPROFILE').catch(() => undefined)) ?? (await $.env.get('HOME').catch(() => undefined)))
  const dir = config || (home ? `${home}/.claude` : '')
  return dir ? $.fs.exists(`${dir}/armada/tempo-kapali`).catch(() => false) : false
}

async function evDizini($: Api): Promise<string | undefined> {
  const r = await $.process.run(['cmd.exe', '/d', '/c', 'echo %USERPROFILE%']).catch(() => undefined)
  const ev = r?.exitCode === 0 ? r.stdout.trim() : ''
  return ev && !ev.includes('%') ? ev.replace(/\\/g, '/') : undefined
}

async function kuralYukle($: Api): Promise<void> {
  const kok = await $.session.root()
  const yol = `${kok}/.claude/kovan.json`
  if (!(await $.fs.exists(yol))) return
  try {
    const j: unknown = JSON.parse(await $.fs.read(yol))
    if (!isKural(j)) throw new Error('saglik[] ve takvim[] beklenir')
    kural = j
  } catch (err) {
    await olay($, `kovan.json okunamadı: ${String(err)}`)
    return
  }
  const ev = await evDizini($)
  const coz = (p: string) => (p.startsWith('~/') ? (ev ? `${ev}/${p.slice(2)}` : undefined) : p)
  gunlukYolu = ev ? `${ev}/.claude/kovan/gunluk.log` : undefined
  ofisYolu = kural.ofis ? coz(kural.ofis.urlDosyasi) : undefined
}

async function paneAc($: Api): Promise<void> {
  await update($, paneOpen, () => true)
  await $.ui.open({ id: PANE, title: TITLE })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'kovan', description: 'Kovan paneli; dur, devam, kuru' })
    await kuralYukle($)
    const hata = (err: unknown) => olay($, `kovan hatası: ${String(err)}`)
    $.clock.every(KALP_MS, () => void kalp($).catch(hata))
    if (kural) $.clock.every(BEKCI_MS, () => void bekciTur($).catch(hata))
    void kalp($).catch(hata)
    return next(e)
  })

  on('command.run', { command: 'kovan' }, async ($, e) => {
    const arg = e.args.trim()
    if (arg === 'dur' || arg === 'kuru') {
      await $.store.set('mod', arg)
      await olay($, `mod: ${arg}`)
      return { text: arg === 'dur' ? 'Kovan durdu: istem göndermez.' : 'Kovan kuru: istem yerine olay günlüğüne yazar.' }
    }
    if (arg === 'devam') {
      await $.store.set('mod', 'normal')
      await olay($, 'mod: normal')
      return { text: 'Kovan devam ediyor.' }
    }
    if (await read($, paneOpen)) {
      await $.ui.close({ id: PANE })
      await update($, paneOpen, () => false)
      return { text: 'Kovan paneli kapandı.' }
    }
    await paneAc($)
    return { text: 'Kovan paneli açıldı.' }
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) await update($, paneOpen, () => false)
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.origin.kind === 'composer' || e.origin.kind === 'bridge') lastUserPromptAt = await $.clock.now()
    return next(e)
  })

  on('turn.start', ($, e, next) => {
    if (!e.agentId) isBusy = true
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId) {
      isciler.delete(e.agentId)
      bitenler.add(e.agentId)
      return next(e)
    }
    isBusy = false
    if (/kuyruk boş/i.test(e.answer)) kuyrukBosAt = await $.clock.now()
    aktifIssue = /#\d+/.exec(e.answer)?.[0] ?? aktifIssue
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    if (!kural) return next(e)
    const red = isciIzni(sonVali?.durum ?? 'YAVAS', sonFiveHour, isciler.size, e.model, kural.azamiIsci, sonVali?.fren)
    if (red) {
      await olay($, red)
      return { deny: red }
    }
    const r = await next(e)
    if (r.agentId && !bitenler.has(r.agentId)) isciler.add(r.agentId)
    return r
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const { Text } = $.ui.resolve(e)
    const v = await read($, view)
    return <Text dimColor>{v.bant}</Text>
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Link, Text } = $.ui.resolve(e)
    const v = await read($, view)
    const saat = (at: number) => new Date(at).toTimeString().slice(0, 5)
    const ofis = ofisYolu ? (await $.fs.read(ofisYolu).catch(() => '')).trim() : ''
    return (
      <Box flexDirection="column">
        <Text bold>{v.bant}</Text>
        <Text dimColor>{v.sebep}{v.hasConfig ? '' : ' · kovan.json yok, yalnız vali'}</Text>
        {ofis && <Link href={ofis} label="Ofis" />}
        <Text bold>Son olaylar</Text>
        {v.olaylar.length === 0 && <Text dimColor>Henüz olay yok.</Text>}
        {v.olaylar.slice(-PANEL_OLAY).map(o => <Text>{saat(o.at)} {o.text}</Text>)}
        <Text bold>Sıradaki rutinler</Text>
        {v.siradaki.length === 0 && <Text dimColor>Rutin yok.</Text>}
        {v.siradaki.map(s => <Text>{s}</Text>)}
        <Text bold>Bekçi</Text>
        {v.bekci.length === 0 && <Text dimColor>Henüz kontrol yok.</Text>}
        {v.bekci.map(b => <Text color={b.isOk ? 'green' : 'red'}>{b.isOk ? 'iyi' : 'düştü'} {b.ad} {saat(b.at)} {b.ozet}</Text>)}
      </Box>
    )
  })
}
