---
name: video-izle
description: Videoyu gerçekten izleme kuralı (görüntü + ses birlikte). Kullanıcı video linki ya da dosyası verip "izle", "bak", "analiz et", "ne anlatıyor", "sahte mi" derse veya /watch çağırırsa ÖNCE oku. Araç armada-izle. YouTube, Instagram Reels, TikTok, X, yerel mp4.
---

# Video izle

Amaç: videoyu yalnız altyazıdan değil, **kareler + ses dökümü + ekrandaki yazı** üçlüsünden anlamak. Araç `armada-izle` (`~/.claude/skills/armada-izle/izle.py`); bu skill onu nasıl kullanacağını söyler. `watch` eklentisi Windows'ta çöker, kullanma.

## Yasaklar
- Yalnız transkriptle cevap **yasak** (`--no-frames` yalnız kullanıcı açıkça "sadece transkript" derse).
- Kareleri okumadan cevap verme. Aracın listelediği **her** `KARE` satırını tek mesajda paralel `Read` et.
- "Döküm: YOK" ile yetinme: ses varsa whisper'ın neden düştüğünü (stderr) söyle ve düzelt; ses yoksa bunu cevapta belirt.

## Adımlar
1. Önce kütüphane: araç `zaten var: <yol>` derse o kaydı oku; özet/dersler soruyu karşılıyorsa yeniden izleme, karşılamıyorsa `--force`.
2. Çalışma klasörü scratchpad'de olsun (video repoya girmez):
   `python -I ~/.claude/skills/armada-izle/izle.py "<url|dosya>" --out "<scratch>/izle-<kısa-ad>"`
   - Varsayılan sahne modu slayt/ekran değişimlerini yakalar, yinelenen kareyi atar. Ekranda yazı, kod, slayt, arayüz varsa: `--res 1280`.
   - 10 dk'dan uzun videoda soru belli bir kısımla ilgiliyse `--start/--end`.
3. Döküm sırası araçta: altyazı > yerel whisper (`whisper-ctranslate2`). Dil belliyse `--lang tr` / `--lang en`.
4. Dökümde "bakın burada", "şu ekranda" gibi işaret anları varsa o saniyelere ek kare al:
   `... izle.py "<url>" --at 0:42,1:15 --res 1280 --out "<scratch>/izle-<kısa-ad>-cue"`
5. Cevabı üç kaynaktan kur ve zaman damgası ver: söylenen (döküm), gösterilen (kare), ekranda yazan (kare içi metin). Görüntü ile söylenen çelişiyorsa bunu ayrıca söyle.
6. Özeti ve `[m:ss]` atıflı dersleri aracın verdiği kütüphane dosyasına yaz (`armada-izle` "Sonra").

## İndirme başarısızsa
- Instagram/TikTok giriş isterse: `yt-dlp --cookies-from-browser firefox -o "<out-dir>/video.%(ext)s" "<url>"` (Chrome çerezleri Windows'ta çoğu zaman okunamaz), sonra `izle.py "<out-dir>/video.mp4"` yerel dosyayla.
- Hata yt-dlp kaynaklıysa önce sürümü güncelle (`python -m pip install -U yt-dlp`), yine olmazsa kullanıcıya söyle; başka siteden kopya arama.

## "Satış mı, öğretim mi?" analizi istenirse
Şu işaretleri kare ve dökümden say, her biri için zaman damgası ver:
- Token/maliyet rakamı ya da başarısız deneme gösteriliyor mu?
- Başlık ajan sayısı / "gözetimsiz saat" mi, yoksa doğrulama adımı (test, kabul ölçütü) gösteriliyor mu?
- Repo/doküman yerine kurs, topluluk, "stack" linki mi var?
- Demo to-do / landing / klon mu, uzun ömürlü kod tabanı mı?
- Ana fikir MCP/eklenti yığını mı?
- Tek ajanla karşılaştırma, süre, gerçek çıktı var mı?

## Temizlik
Kullanıcı devam sorusu sormayacaksa `<out-dir>` klasörünü sil. Video dosyaları repoya asla girmez.
