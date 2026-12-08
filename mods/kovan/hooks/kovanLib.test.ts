import { expect, test } from 'claude-code/testing'

import { baglamKaydi, bantMetni, bekciAdim, BEKCI_BOS, dagitimGorevleri, isciIzni, tempoPct, turArasiMs, vadesiGelenler, vali } from './kovanLib'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const NOW = new Date(2026, 9, 21, 12, 0).getTime()
// Haftanın %35'i geçmiş: sıfırlanmaya 7 günün %65'i kaldı.
const RESET_AT_35 = NOW + 0.65 * 7 * DAY

test('tempo: haftalık pencerenin geçen yüzdesi', () => {
  expect(Math.round(tempoPct(NOW, RESET_AT_35))).toBe(35)
  expect(tempoPct(NOW, NOW)).toBe(100)
  expect(tempoPct(NOW, NOW + 7 * DAY)).toBe(100 / 7)
  // Haftanın ilk günü taban: %10 kullanım FREN değil.
  expect(tempoPct(NOW, NOW + 6.5 * DAY)).toBe(100 / 7)
  expect(vali({ now: NOW, fiveHour: { pct: 10 }, week: { pct: 20, resetsAt: NOW + 7 * DAY } }).durum).toBe('CALIS')
})

test('vali BEKLE: 5 saatlik 80 sınırı, haftalık 98', () => {
  const week = { pct: 10, resetsAt: RESET_AT_35 }
  expect(vali({ now: NOW, fiveHour: { pct: 79.9 }, week }).durum).toBe('CALIS')
  const b = vali({ now: NOW, fiveHour: { pct: 80, resetsAt: NOW + HOUR }, week })
  expect(b.durum).toBe('BEKLE')
  expect(b.bekleUntil).toBe(NOW + HOUR)
  expect(vali({ now: NOW, fiveHour: { pct: 10 }, week: { pct: 98, resetsAt: RESET_AT_35 } }).durum).toBe('BEKLE')
  expect(vali({ now: NOW, fiveHour: { pct: 10 }, week: { pct: 97.9, resetsAt: RESET_AT_35 } }).durum).toBe('YAVAS')
})

test('vali SENDE: son kullanıcı istemi 20 dk penceresi, BEKLE önce gelir', () => {
  const ok = { now: NOW, fiveHour: { pct: 10 }, week: { pct: 10, resetsAt: RESET_AT_35 } }
  expect(vali({ ...ok, lastUserPromptAt: NOW - 19 * MIN }).durum).toBe('SENDE')
  expect(vali({ ...ok, lastUserPromptAt: NOW - 20 * MIN }).durum).toBe('CALIS')
  expect(vali({ ...ok, fiveHour: { pct: 95 }, lastUserPromptAt: NOW - MIN }).durum).toBe('BEKLE')
})

test('vali YAVAS: haftalık tempo + 10 sınırı', () => {
  const g = (pct: number) => vali({ now: NOW, fiveHour: { pct: 10 }, week: { pct, resetsAt: RESET_AT_35 } })
  expect(g(45).durum).toBe('CALIS')
  expect(g(45.1).durum).toBe('YAVAS')
  expect(g(45).fren).toBe(undefined)
  expect(g(45.1).fren).toBe(true)
  expect(Math.round(g(45).tempo!)).toBe(35)
})

test('vali: tempo düğmesi kapalıyken FREN yok', () => {
  const g = (tempoKapali?: boolean) => vali({ now: NOW, fiveHour: { pct: 10 }, week: { pct: 90, resetsAt: RESET_AT_35 }, tempoKapali })
  expect(g().fren).toBe(true)
  expect(g(true).fren).toBe(undefined)
  expect(g(true).durum).toBe('CALIS')
})

test('vali: ölçüm yoksa YAVAS', () => {
  expect(vali({ now: NOW }).durum).toBe('YAVAS')
  expect(vali({ now: NOW, fiveHour: { pct: 10 } }).durum).toBe('YAVAS')
})

test('tur arası', () => {
  expect(turArasiMs('CALIS')).toBe(2 * MIN)
  expect(turArasiMs('YAVAS')).toBe(60 * MIN)
  expect(turArasiMs('SENDE')).toBe(Infinity)
  expect(turArasiMs('BEKLE')).toBe(Infinity)
})

test('işçi kapısı', () => {
  expect(isciIzni('CALIS', 10, 0, 'sonnet')).toBe(null)
  expect(isciIzni('CALIS', 10, 0, undefined)).toBe(null)
  expect(isciIzni('CALIS', 10, 0, 'opus')).toContain('opus')
  expect(isciIzni('CALIS', 10, 0, 'claude-opus-5-5')).toContain('opus')
  expect(isciIzni('CALIS', 10, 1, 'sonnet')).toContain('işçi')
  expect(isciIzni('CALIS', 10, 2, 'sonnet', 3)).toBe(null)
  expect(isciIzni('CALIS', 10, 3, 'sonnet', 3)).toContain('en fazla 3')
  expect(isciIzni('BEKLE', 10, 0, 'sonnet')).toContain('BEKLE')
  expect(isciIzni('YAVAS', 70, 0, 'sonnet')).toContain('%70')
  expect(isciIzni('YAVAS', 69.9, 0, 'sonnet')).toBe(null)
  expect(isciIzni('YAVAS', 10, 0, 'sonnet', 1, true)).toContain('FREN')
})

test('takvim: tek seferlik rutin', () => {
  const r = [{ ad: 'olcum', an: '2026-10-21T10:00', istem: 'kovan: rutin olcum' }]
  expect(vadesiGelenler(r, new Date(2026, 9, 21, 9, 59).getTime(), new Set())).toEqual([])
  const v = vadesiGelenler(r, NOW, new Set())
  expect(v.map(x => x.anahtar)).toEqual(['rutin:olcum:2026-10-21'])
  expect(vadesiGelenler(r, NOW + 3 * DAY, new Set(['rutin:olcum:2026-10-21']))).toEqual([])
})

test('takvim: günlük rutin ve gün dönümü', () => {
  const r = [{ ad: 'sabah', gunluk: '08:30', istem: 'kovan: rutin sabah' }]
  expect(vadesiGelenler(r, new Date(2026, 9, 21, 8, 29).getTime(), new Set())).toEqual([])
  const done = new Set(['rutin:sabah:2026-10-21'])
  expect(vadesiGelenler(r, new Date(2026, 9, 21, 8, 30).getTime(), new Set()).map(x => x.anahtar)).toEqual(['rutin:sabah:2026-10-21'])
  expect(vadesiGelenler(r, new Date(2026, 9, 21, 23, 59).getTime(), done)).toEqual([])
  expect(vadesiGelenler(r, new Date(2026, 9, 22, 0, 30).getTime(), done)).toEqual([])
  expect(vadesiGelenler(r, new Date(2026, 9, 22, 8, 31).getTime(), done).map(x => x.anahtar)).toEqual(['rutin:sabah:2026-10-22'])
})

test('bekçi: iki düşüşte arıza, 60 dk bastırma, bir kez düzeldi', () => {
  let s = BEKCI_BOS
  let r = bekciAdim(s, false, NOW)
  expect(r.olay).toBe(null)
  r = bekciAdim(r.durum, false, NOW + 5 * MIN)
  expect(r.olay).toBe('ariza')
  r = bekciAdim(r.durum, false, NOW + 10 * MIN)
  expect(r.olay).toBe(null)
  r = bekciAdim(r.durum, false, NOW + 66 * MIN)
  expect(r.olay).toBe('ariza')
  r = bekciAdim(r.durum, true, NOW + 70 * MIN)
  expect(r.olay).toBe('duzeldi')
  r = bekciAdim(r.durum, true, NOW + 75 * MIN)
  expect(r.olay).toBe(null)
  s = r.durum
  expect(s.ardisik).toBe(0)
  // Tek düşüş, sonra iyi: hiç bildirim yok.
  r = bekciAdim(bekciAdim(BEKCI_BOS, false, NOW).durum, true, NOW + MIN)
  expect(r.olay).toBe(null)
})

test('dağıtım: değişen dosyaya uyan görevler', () => {
  const d = [
    { yollar: ['src/supervisor/panel/**', 'web/src/**'], gorevler: ['project-supervisor-panel'] },
    { yollar: ['src/supervisor/goruntu/**'], gorevler: ['project-supervisor-goruntu-anka'] },
    { yollar: ['scripts/hat-bekcisi.ps1'], gorevler: ['project-supervisor-hat-bekcisi-anka'] },
  ]
  expect(dagitimGorevleri(d, ['web/src/App.tsx', 'docs/DEVIR.md'])).toEqual(['project-supervisor-panel'])
  expect(dagitimGorevleri(d, ['scripts/hat-bekcisi.ps1', 'src/supervisor/panel/x.py'])).toEqual(['project-supervisor-panel', 'project-supervisor-hat-bekcisi-anka'])
  expect(dagitimGorevleri(d, ['README.md'])).toEqual([])
  expect(dagitimGorevleri(d, ['src\\supervisor\\goruntu\\a.py'])).toEqual(['project-supervisor-goruntu-anka'])
})

test('bant metni', () => {
  const v = vali({ now: NOW, fiveHour: { pct: 42 }, week: { pct: 31, resetsAt: RESET_AT_35 } })
  expect(bantMetni(v, 42, 31, '#29', 1, 'normal')).toBe('Kovan CALIS · 5s %42 · hafta %31 (tempo %35) · #29 · işçi 1')
  expect(bantMetni(vali({ now: NOW }), undefined, undefined, undefined, 0, 'kuru')).toBe('Kovan YAVAS (kuru) · 5s ? · hafta ? · işçi 0')
})

test('bağlam kaydı: yüzde ve son turdan artış', () => {
  expect(baglamKaydi(undefined, 12.4)).toBe('bağlam %12')
  expect(baglamKaydi(12, 19.6)).toBe('bağlam %20 (+8)')
  expect(baglamKaydi(40, 8)).toBe('bağlam %8 (-32)')
})
