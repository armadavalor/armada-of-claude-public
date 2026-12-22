# <PROJE ADI>

Tek paragraf: ne, kim için, hangi stack. Güncel durum: <faz / son milestone>.

## Komutlar
- dev: `<komut>` | typecheck: `<komut>` | lint: `<komut>` | test: `<komut>` (quiet reporter, `| tail -40`)

## Mimari (yalnız koddan okunamayan; 5 satır max)
- <katman / paket> → <sorumluluk>
- Kritik dosyalar: `<yol>` (motor), `<yol>` (auth) — bunlara dokunmadan önce plan mode.

## Konvansiyonlar
- <dil/locale kuralı>, <stil kuralı>, <isimlendirme istisnası>
- Kullanıcı görünür metin: <dil>, Title Case değil cümle düzeni (AI'nın ALL CAPS alışkanlığı yasak).
- Görsel iş: referans = KANONIK'teki yol; bitti = ekran görüntüsü/render + referansla karşılaştırma.

## YAPMA
- <proje özel yasaklar>
- Kapsam dışı dosyayı değiştirme (okumak serbest); istenmeyen refactor; istenmeyen test bloat'u.
- Commit'lenmiş migration'ı düzenleme (uygulanmış ortamlar ayrışır); yeni migration yaz.

## Hafıza ve arşiv (docs/)
- Oturum başında "Proje hafızası" bloğu gelir (Armada of Claude modu). Gelmediyse önce `docs/DEVIR.md` oku.
- `docs/DEVIR.md`: nerede kaldık (iş bitince `/devir`). `docs/KARARLAR.md`: yalnız AKTİF satırlar geçerli. `docs/KANONIK.md`: varlıkların tek geçerli yolu. `docs/DERSLER.md`: yanlış-sandıklar ve dersler. `docs/LISANSLAR.md`: dışarıdan gelen her varlık/paketin kaynağı ve lisansı (eklerken satır).
- `_arsiv/` ve `<!-- durum: arşiv -->` taşıyan dosyalar geçersiz: okuma, kopyalama, örnek alma. Glob sonucunda çıkarsa yok say.
- `graphify-out/` varsa açık uçlu kod sorusunda (hangi dosya, ne neyi çağırıyor) önce `graphify query "<soru>"`; bilinen dosyada doğrudan oku. Grafik commit kancasıyla AST'den kendini günceller (LLM yok); doküman/görsel için `/graphify --update`.
- Yön değişince: KARARLAR'a satır, eski varlık `_arsiv/YYYY-MM-ad/` (+NEDEN.md), KANONIK güncelle; tek commit. Temizlik, pivot, dondurma, tatbikat: `/temizlik`. Pre-commit hafıza kapısı `.githooks/` (bypass yalnız kullanıcı isterse: `--no-verify`).

## İş bölümü
- Birleştirmeden önce `/code-review`; projenin kırmızı çizgileri `REVIEW.md`'de (kök).
- Model seçimi, tempo ve Codex/agy kuralları: global CLAUDE.md (Codex yalnız kullanıcı deyince, `AGENTS.md`).
