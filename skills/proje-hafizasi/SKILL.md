---
name: proje-hafizasi
description: Projede docs/KARARLAR.md, DEVIR.md, KANONIK.md, DERSLER.md ile çalışırken, bir varlığın (logo, renk, şema, ana modül, prompt) geçerli yolunu ararken, çelişen bilgi/eski karar görünce, yeni ya da hafızasız projede ya da Armada kit yollarını ararken oku. Arşivleme/pivot/dondurma için temizlik skill'i.
---

# Proje hafızası

Amaç: uzun projede eski karar, eski tasarım ve yanlış bilinen şeyler yeni işe karışmasın.

## Doğruluk sırası
kod > `docs/KARARLAR.md` (yalnız AKTİF satırlar) > `docs/DEVIR.md` > ajan hafızası / eski sohbet. Çelişkide kodla git, sonucu KARARLAR'a yaz ve raporda söyle.
Ajan hafızası (`MEMORY.md`) modele talimat olarak sunulmaz: kesin kural (yasak, izin, git kuralı) hafızaya değil CLAUDE.md'ye yazılır. İndeks 200 satır / 25 KB'ı geçerse Claude Code uyarır; geçmeden sadeleştir.

## Varlıklar
Logo, renk, şema, ana modül, prompt: yalnız `docs/KANONIK.md`'deki yol geçerli. Orada yoksa tahmin etme, sor. Görsel işin referans görseli (mockup, ekran görüntüsü, render) da KANONIK'te yol olarak durur; görsel iş "bitti" = çıktının ekran görüntüsü/render'ı + bu referansla karşılaştırma.

## Arşiv geçersizdir
`_arsiv/`, `archive/`, `old/`, `legacy/` klasörleri ve `<!-- durum: arşiv -->` taşıyan dosyalar okunmaz, kopyalanmaz, örnek alınmaz (kullanıcı o dosyayı açıkça isterse istisna). Arama sonucunda çıkarsa yok say. NEDEN.md okunabilir.

## Dosya hijyeni
- Deneme dosyası scratchpad'e yazılır, repoya değil. `-final`, `-v2`, `kopya` adlı dosya üretme: üzerine yaz ya da arşivle.
- Yön değişince (pivot) KARARLAR satırı + eski varlığı `_arsiv/YYYY-MM-ad/` altına (yanına NEDEN.md) + KANONIK güncellemesi tek commit'te yapılır. Adımlar `temizlik` skill'inde.
- Aynı ders iki kez yaşanırsa DERSLER'den proje CLAUDE.md'nin YAPMA bölümüne terfi eder.

## Kur ve tara
- Yeni ya da hafızasız proje: `pwsh ~/.claude/hafiza/hafiza.ps1 kur <repo> -Yon "..."` (var olan dosyaya dokunmaz).
- Sağlık taraması sıfır token: `pwsh ~/.claude/hafiza/hafiza.ps1 kontrol <repo>`. Pre-commit kapısı `kontrol -Kapi`.

## Armada of Claude
Bu düzenin adı; başka hesaba taşınan genel iyileştirme kipi. Kaynak: kitin git deposu; bu makinedeki klonun yolu `~/.claude/armada-kit.json` → `kitPath` (install.ps1, README). İçinde hafıza şablonları (`templates/project/`), `hafiza/hafiza.ps1`, `/temizlik`, `mods/armada` dashboard'u (`/hub`, `/devir`; projeler `claude plugin configure armada@inline` ile girilir). Eski ECC kuralları, skill junction'ları ve settings yedeği `~/.claude/archive/`'te; geri almak için `archive/restore-skill-junctions.ps1`.
Kite katkı: `kit/GELEN.md`'ye satır yaz, kit dosyasını doğrudan düzenleme.
