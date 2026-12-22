---
name: armada-izle
description: Video izleme aracı (watch eklentisinin Windows'ta çökmeyen yerine). Kullanıcı YouTube/X/TikTok/Instagram linki ya da yerel video verip "izle", "bak", "analiz et", "ne anlatıyor" derse kullan. İndirir, altyazıyı ya da yerel whisper dökümünü çıkarır, zaman damgalı kareler ve rapor.md üretir.
---

# Armada izle

Neden var: watch eklentisi macOS varsayımlı (PATH'te `yt-dlp`, `ffmpeg`, `ffprobe`; `brew` önerisi), Windows'ta çöker. Bu araç yalnız Python modülleri ister: `yt_dlp`, `imageio_ffmpeg` (eksikse kurulum komutunu söyler). Kural tarafı (kare okumadan cevap verme, üç kaynak) `video-izle` skill'inde; araç bu.

## Kullanım
Çıktıyı scratchpad'e ver, repoya asla:
```
python -I ~/.claude/skills/armada-izle/izle.py "<url|dosya>" --out "<scratch>/izle-<kısa-ad>"
```
- Kare seçimi varsayılan **sahne modu**: kesim/slayt değişiminden 0.5 sn sonrası + en geç birkaç sn'de bir yedek kare; birbirine benzeyen kareler (dönen konuşan kafa) atılır, `--max-frames 30` tavanı. Az kare geliyorsa `--scene 0.2`; sabit aralık için `--every 20` (sn). Uzun videoda `--start 3:00 --end 6:00`.
- İşaret anları ("bakın burada"): ayrı bir `--out` ile `--at 0:42,1:15` (yalnız o anların karesi; kütüphane kaydı engellemez, kayda dokunmaz).
- Kanal/oynatma listesi: `--liste` hiçbir şey indirmez; sıra, süre, tarih, kütüphanede var mı, başlık, url basar. Kanal kökü değil `@kanal/videos` ver.
- Ekranda yazı/arayüz varsa `--res 1280`. Dil: `--lang en,tr` (dil başına ayrı denenir; `tr` 429 verirse diğeri kalır).
- Döküm sırası: elle altyazı > `-orig` otomatik > yerel whisper (`whisper-ctranslate2`, small, CPU). Videoda ses yoksa "ses yok" der.

Çıktı: `rapor.md` (meta + kare listesi + zaman damgalı döküm), `dokum.txt`, `kareler/NNN_m-ss.jpg`, stdout'ta `KARE m:ss <yol>` satırları.

## Video kütüphanesi
Her izleme `~/.claude/video-kutuphanesi/<platform>-<id>.md` kaydı (meta + url + boş "Özet" ve "Dersler ([m:ss] atıflı)") ve `INDEX.md`'ye tek satır açar. Kişisel içerik: kit dışında kalır.
- Kayıt varsa araç indirmez, `zaten var: <yol>` der: önce o dosyayı oku, soru oradan cevaplanıyorsa yeniden izleme. Gerekirse `--force` (mevcut kayıt ve notlar korunur).
- Kanal/koleksiyon öğrenme işleri (`/ogren` vb.) bu klasörü ortak kaynak sayar.

## Sonra
1. `rapor.md`'yi oku, `KARE` satırlarındaki kareleri tek mesajda paralel `Read` et (hepsini; atlarsan cevapta söyle).
2. Cevabı döküm + kare + kare içi yazıdan kur, zaman damgası ver.
3. Kütüphane dosyasının "Özet"ine 2-4 cümle, "Dersler"ine madde başına `[m:ss]` atıflı uygulanabilir ders yaz (aracın verdiği `kütüphane:` yolu; `--force` ile yeniden izlediysen var olanı güncelle).
4. Araç bilgisi çıktıysa `~/.claude/araclar/<araç>.md` "Video notları"na yaz (`arac-rotasi`).
5. Kullanıcı devam etmeyecekse `--out` klasörünü sil.

Öz test: `python -I izle.py --selftest`. Betiği değiştirince koş.

## Geliştirme fikirleri
- Türkçe whisper modeli seçimi, uzun videoda parça parça döküm.
