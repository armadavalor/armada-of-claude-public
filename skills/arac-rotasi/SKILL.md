---
name: arac-rotasi
description: Harici bir araçla (ör. Blender, Codex, Gemini, Unity) iş başlatmadan, bu araçlara ajan/çocuk brief'i yazmadan ya da bir araçla ilgili yeni ders/video notu çıktığında oku. Kullanıcının araç başına biriktirdiği kurulum yolları, tuzaklar ve kalite kurallarının (rota) yerini ve güncelleme kuralını söyler.
---

# Araç rotaları
<!-- armada-of-claude -->

Kullanıcıya özel, projeler arası araç bilgisi `~/.claude/araclar/<araç>.md` dosyalarında, araç başına bir dosya. Bu klasör kit dışıdır: kit onu kurmaz, eşitlemez, silmez. Hangi rotalar var: `ls ~/.claude/araclar/`. Klasör ya da araç dosyası yoksa ve kullanıcı o araçla çalışıyorsa bu skill'in yanındaki `sablon.md`'den oluştur.

Kural:
1. İşe başlamadan ilgili dosyayı oku; brief yazıyorsan gereken satırları brief'e koy (çocuk bu dosyayı görmeyebilir).
2. İşte yeni bir ders çıkarsa (tuzak, işe yarayan ayar, kullanıcı kararı) aynı dosyaya tarihli tek satır ekle; yanlışlanan maddeyi sil. Dosya şişmesin: özet değil, "şunu yap/yapma".
3. Video izlenince (`video-izle`) çıktı dosyanın "Video notları" bölümüne 3-8 uygulanabilir madde olarak girer; kalıcı olanlar "Teknik dersler"e taşınır.
4. Projeye özel boru hattı (ör. bir oyunun içe aktarma ayarı) o projenin repo'sunda kalır, buraya yalnız işaretçi.
5. Genel, herkese yarayan bir ders kite aitse `kit/GELEN.md`'ye satır yaz; rota dosyasına kişisel yol/hesap yazılabilir ama kite girmez.
