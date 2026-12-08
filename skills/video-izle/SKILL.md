---
name: video-izle
description: Videoyu gerçekten izleme kuralı (görüntü + ses birlikte). Kullanıcı video linki ya da dosyası verip "izle", "bak", "analiz et", "ne anlatıyor", "sahte mi" derse veya /watch çağırırsa watch skill'inden ÖNCE oku. YouTube, Instagram Reels, TikTok, X, yerel mp4.
---

# Video izle

Amaç: videoyu yalnız altyazıdan değil, **kareler + ses dökümü + ekrandaki yazı** üçlüsünden anlamak. `watch` eklentisi (bradautomates/claude-video) aracı; bu skill onu nasıl kullanacağını söyler. Eklenti önbelleğini düzenleme, güncellemede silinir.

## Yasaklar
- `--detail transcript` **yasak** (kare çıkarmaz). Yalnız kullanıcı açıkça "sadece transkript" derse.
- Kareleri okumadan cevap verme. Script'in listelediği **her** kareyi tek mesajda paralel `Read` et.
- "Transcript: none" çıktısıyla yetinme; aşağıdaki yerel döküm adımı zorunlu.

## Adımlar
1. `SKILL_DIR` = watch skill klasörü (`~/.claude/plugins/cache/claude-video/watch/<sürüm>/skills/watch`). Windows'ta `python` kullan.
2. Çalışma klasörü scratchpad'de olsun ki video dosyası kalsın:
   `python "$SKILL_DIR/scripts/watch.py" "<url>" --detail balanced --out-dir "<scratch>/video-<kısa-ad>"`
   - Ekranda yazı, kod, slayt, arayüz varsa: `--resolution 1024`.
   - 10 dk'dan uzun videoda soru belli bir kısımla ilgiliyse `--start/--end`.
3. Rapor **"Transcript: none available"** derse (Reels, TikTok, altyazısız video), indirilen videoyu yerelde dök:
   `PYTHONUTF8=1 whisper-ctranslate2 --model small --device cpu --compute_type int8 --output_format txt --output_dir "<out-dir>" "<out-dir>/video.<uzantı>"`
   Dil belliyse `--language tr` / `--language en`. Dosyayı `ls "<out-dir>"/video.*` ile bul.
4. Transkriptte "bakın burada", "şu ekranda" gibi işaret anları varsa o saniyelere ek kare al:
   `... watch.py "<url>" --timestamps 0:42,1:15 --resolution 1024 --out-dir "<out-dir>-cue"`
5. Cevabı üç kaynaktan kur ve zaman damgası ver: söylenen (döküm), gösterilen (kare), ekranda yazan (kare içi metin). Görüntü ile söylenen çelişiyorsa bunu ayrıca söyle.

Windows'ta ya da watch çökerse `armada-izle` skill'ini kullan (`~/.claude/skills/armada-izle/izle.py`).

## İndirme başarısızsa
- Instagram/TikTok giriş isterse: `yt-dlp --cookies-from-browser firefox -o "<out-dir>/video.%(ext)s" "<url>"` (Chrome çerezleri Windows'ta çoğu zaman okunamaz), sonra `watch.py "<out-dir>/video.mp4"` yerel dosyayla.
- Hata yt-dlp kaynaklıysa önce sürümü güncelle (`yt-dlp -U` ya da `uv tool upgrade yt-dlp`), yine olmazsa kullanıcıya söyle; başka siteden kopya arama.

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
