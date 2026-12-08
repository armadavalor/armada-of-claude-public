// kovan: saf karar mantığı (vali, işçi kapısı, takvim, bekçi, dağıtım, bant).
// Motor çağrısı yok; kovan.tsx bunları çağırır, kovanLib.test.ts sınar.
import type { BekciDurum, Durum, Rutin } from '../types'

export type { BekciDurum, Durum, Rutin }

const MIN = 60_000
const WEEK_MS = 7 * 24 * 60 * MIN

export const FIVE_HOUR_BEKLE = 80
export const WEEK_BEKLE = 98
export const TEMPO_PAYI = 10
export const SENDE_MS = 20 * MIN
export const YAVAS_ISCI_ESIGI = 70
export const ARIZA_ARDISIK = 2
export const ARIZA_SUSKUN_MS = 60 * MIN

export type Pencere = { pct: number; resetsAt?: number }
/** tempoKapali: tempo düğmesi (<config>/armada/tempo-kapali) açık, FREN uygulanmaz. */
export type ValiGirdi = { now: number; fiveHour?: Pencere; week?: Pencere; lastUserPromptAt?: number; tempoKapali?: boolean }
export type ValiSonuc = { durum: Durum; tempo: number | null; sebep: string; bekleUntil?: number; fren?: boolean }

/** Haftanın ilk saatlerinde yapay FREN olmasın: tempo en az bir günlük pay (1/7). */
export const TEMPO_TABAN = 100 / 7

/**
 * Haftalık pencerenin geçen yüzdesi, TEMPO_TABAN..100.
 * Dört kopya: eş tut — kit/statusline-pace.ps1, kit/mods/armada/hooks/habits.ts (weeklyTempo), kit/mods/cache-tax/hooks/cacheTaxLib.ts (tempoPct).
 * Dördü de tempo düğmesine (bayrak `<config>/armada/tempo-kapali`) uyar: kapalıyken FREN yok.
 */
export function tempoPct(now: number, weekResetsAt: number): number {
  const left = Math.min(Math.max(weekResetsAt - now, 0), WEEK_MS)
  return Math.max(TEMPO_TABAN, ((WEEK_MS - left) / WEEK_MS) * 100)
}

export function vali(g: ValiGirdi): ValiSonuc {
  const { now, fiveHour, week } = g
  const tempo = week?.resetsAt !== undefined ? tempoPct(now, week.resetsAt) : null
  if (fiveHour && fiveHour.pct >= FIVE_HOUR_BEKLE) {
    return { durum: 'BEKLE', tempo, sebep: `5 saatlik %${fiveHour.pct}`, bekleUntil: fiveHour.resetsAt }
  }
  if (week && week.pct >= WEEK_BEKLE) {
    return { durum: 'BEKLE', tempo, sebep: `haftalık %${week.pct}`, bekleUntil: week.resetsAt }
  }
  if (g.lastUserPromptAt !== undefined && now - g.lastUserPromptAt < SENDE_MS) {
    return { durum: 'SENDE', tempo, sebep: 'kullanıcı oturumda' }
  }
  if (!fiveHour || !week || tempo === null) return { durum: 'YAVAS', tempo, sebep: 'kota ölçümü yok' }
  if (!g.tempoKapali && week.pct > tempo + TEMPO_PAYI) {
    return { durum: 'YAVAS', tempo, sebep: `haftalık %${week.pct} > tempo %${Math.round(tempo)} + ${TEMPO_PAYI} (FREN)`, fren: true }
  }
  return { durum: 'CALIS', tempo, sebep: 'kota tempoda' }
}

export function turArasiMs(durum: Durum): number {
  if (durum === 'CALIS') return 2 * MIN
  if (durum === 'YAVAS') return 60 * MIN
  return Infinity
}

/** İşçi açma reddinin sebebi, izin varsa null. */
export function isciIzni(durum: Durum, fiveHourPct: number | undefined, calisanIsci: number, model?: string, azamiIsci = 1, fren = false): string | null {
  if (model && /opus/i.test(model)) return 'kovan: opus işçi açılmaz (Pro planı, işçiler sonnet)'
  if (durum === 'BEKLE') return 'kovan: vali BEKLE, kota sıfırlanana kadar işçi açılmaz'
  if (fren) return 'kovan: FREN (haftalık tempo + 10 üstünde), yeni işçi açılmaz'
  if (calisanIsci >= azamiIsci) return `kovan: zaten ${calisanIsci} işçi çalışıyor (aynı anda en fazla ${azamiIsci})`
  if (durum === 'YAVAS' && (fiveHourPct ?? 0) >= YAVAS_ISCI_ESIGI) {
    return `kovan: YAVAS ve 5 saatlik %${YAVAS_ISCI_ESIGI} üstünde, işçi açılmaz`
  }
  return null
}

const pad = (n: number) => String(n).padStart(2, '0')
const gunAnahtari = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** `YYYY-MM-DDTHH:MM` yerel saat olarak. */
function yerelAn(s: string): number {
  // Ofsetsiz ISO tarih-saat yerel saat sayılır (ECMAScript kuralı).
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) ? new Date(s).getTime() : NaN
}

/** Zamanı gelmiş, yapılmamış rutinler; anahtar `rutin:<ad>:<gün>`. */
export function vadesiGelenler(rutinler: readonly Rutin[], now: number, yapildi: ReadonlySet<string>): { rutin: Rutin; anahtar: string }[] {
  const out: { rutin: Rutin; anahtar: string }[] = []
  const bugun = new Date(now)
  for (const r of rutinler) {
    if (r.an) {
      const t = yerelAn(r.an)
      const anahtar = `rutin:${r.ad}:${r.an.slice(0, 10)}`
      if (t <= now && !yapildi.has(anahtar)) out.push({ rutin: r, anahtar })
      continue
    }
    const m = r.gunluk ? /^(\d{2}):(\d{2})$/.exec(r.gunluk) : null
    if (!m) continue
    const t = new Date(bugun.getFullYear(), bugun.getMonth(), bugun.getDate(), Number(m[1]), Number(m[2])).getTime()
    const anahtar = `rutin:${r.ad}:${gunAnahtari(bugun)}`
    if (t <= now && !yapildi.has(anahtar)) out.push({ rutin: r, anahtar })
  }
  return out
}

export const BEKCI_BOS: BekciDurum = { ardisik: 0, arizada: false }

/** Bir kontrol sonucunu işler; bildirilecek olay varsa döner. */
export function bekciAdim(onceki: BekciDurum, isOk: boolean, now: number): { durum: BekciDurum; olay: 'ariza' | 'duzeldi' | null } {
  if (isOk) {
    return { durum: BEKCI_BOS, olay: onceki.arizada ? 'duzeldi' : null }
  }
  const ardisik = onceki.ardisik + 1
  if (ardisik < ARIZA_ARDISIK) return { durum: { ...onceki, ardisik }, olay: null }
  const isSuskun = onceki.sonBildirim !== undefined && now - onceki.sonBildirim < ARIZA_SUSKUN_MS
  if (isSuskun) return { durum: { ...onceki, ardisik, arizada: true }, olay: null }
  return { durum: { ardisik, arizada: true, sonBildirim: now }, olay: 'ariza' }
}

function globRegex(glob: string): RegExp {
  const src = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\u0000/g, '.*')
  return new RegExp(`^${src}$`)
}

/** Değişen dosyalara uyan dağıtım satırlarının görevleri, sırayla ve tekil. */
export function dagitimGorevleri(dagitim: readonly { yollar: readonly string[]; gorevler: readonly string[] }[], degisen: readonly string[]): string[] {
  const yollar = degisen.map(p => p.replace(/\\/g, '/'))
  const out: string[] = []
  for (const d of dagitim) {
    const res = d.yollar.map(globRegex)
    if (!yollar.some(p => res.some(re => re.test(p)))) continue
    for (const g of d.gorevler) if (!out.includes(g)) out.push(g)
  }
  return out
}

export type Mod = 'normal' | 'dur' | 'kuru'

export function bantMetni(v: ValiSonuc, fiveHourPct: number | undefined, weekPct: number | undefined, aktifIssue: string | undefined, isci: number, mod: Mod): string {
  const pct = (n: number | undefined) => (n === undefined ? '?' : `%${Math.round(n)}`)
  const ek = mod === 'normal' ? '' : ` (${mod})`
  const hafta = `hafta ${pct(weekPct)}${v.tempo !== null && weekPct !== undefined ? ` (tempo %${Math.round(v.tempo)})` : ''}`
  return [`Kovan ${v.durum}${ek}`, `5s ${pct(fiveHourPct)}`, hafta, ...(aktifIssue ? [aktifIssue] : []), `işçi ${isci}`].join(' · ')
}

/** Tur başına bağlam kaydı: devir eşiğini veriyle ayarlamak için yüzde ve son turdan artış. */
export function baglamKaydi(onceki: number | undefined, simdi: number): string {
  const fark = onceki === undefined ? '' : ` (${simdi - onceki >= 0 ? '+' : ''}${Math.round(simdi - onceki)})`
  return `bağlam %${Math.round(simdi)}${fark}`
}
