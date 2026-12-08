# takip — günlük yenilik takipçisi

Anthropic/Claude resmi kanallarını (+ HN, yükselen GitHub repoları, anthropics org: "Topluluk radarı") günde 1 kez tarar, kite katkı sağlayacak yenilikleri **önerir** (uygulamaz). Rapor: `raporlar/YYYY-MM-DD.md`. Yenilik yoksa tek satır "yenilik yok".

Dosyalar: `kaynaklar.md` (kaynak + okuma yöntemi), `gunluk-yenilik.md` (görev prompt'u), `gorulen.json` (tekrar eleme), `raporlar/`.

## Kurulum (başka makine/hesap)
Claude masaüstü uygulaması açıkken, kit klasöründeki bir oturumda:
> `scheduled-tasks` MCP'siyle günlük görev oluştur: taskId `armada-gunluk-yenilik`, her gün 09:30, cwd = bu kit klasörü, model sonnet, effort low, prompt = "`takip/gunluk-yenilik.md` dosyasını oku ve aynen uygula."

(`create_scheduled_task` cron: `30 9 * * *`, yerel saat.) Sonra bir kez `run_scheduled_task` ile dene. Uygulama kapalıysa görev sonraki açılışta çalışır.

## Maliyet
Günde 1 sonnet/low tur. Yenilik yoksa birkaç küçük `curl | head` + tek satırlık rapor (ucuz). Yenilik varsa eşleştirme için kit dosyalarının ilgili kısımları okunur (orta). Tavan: haftada ~7 tur.

## Notlar
- X ve Instagram herkese açık metin vermiyor → manuel (bkz. `kaynaklar.md`).
- Kaynak değişirse yalnız `kaynaklar.md`'yi güncelle.
- Hub'a bağlama: `mods/` bu klasörde değiştirilmez; rapor "Hub bağlama önerisi" bölümüne yazar.
