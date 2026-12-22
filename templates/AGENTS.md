# AGENTS.md — Codex için (<PROJE ADI>)

Codex bu projede **yardımcı işçidir**; orkestratör Claude Code'dur. Görev Claude'dan gelir, sonuç Claude'a döner.

## Önce oku
`CLAUDE.md` (mimari, konvansiyonlar, komutlar, YAPMA listesi). Varsa `.claude/rules/*.md`.

## Dokunma (Claude'a bırak)
- <çekirdek motor / state / domain mantığı klasörleri>
- <auth, ödeme/puan, güvenlik>
- <şema ve migration dosyaları>
- <sürüm/changelog dosyaları>
- Kullanıcı görünür metinlerin anlamı (yalnız taşı/çıkar, yeniden yazma)

## Zorunlu
- <proje özel yasaklar: ör. locale'siz toUpperCase yasak, emoji yasak, global CSS'e dokunma>
- Bitirmeden: `<typecheck komutu> && <lint komutu> && <test komutu>`. Kırmızıysa bitmiş sayma.
- Commit ATMA. Diff çalışma ağacında kalır, Claude inceler.
- Değişiklik yalnız görevin kapsamında; gereken başka dosyayı okumak serbest.

## Bitiş raporu (son mesaj, kısa)
1. Değişen dosyalar (yol listesi)
2. Ne yapıldı, tek paragraf
3. Test/typecheck/lint sonucu (yalnız özet satırı)
4. Emin olmadığın noktalar
