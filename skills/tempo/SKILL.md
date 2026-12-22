---
name: tempo
description: Haftalık limit tempo kararı (statusline `7d:x% tempo:y%`, `5h:`), yeni çocuk oturum/subagent/loop/goal açmadan önce; bağlam şişmesi, autocompact thrash, compact, kesilen çocuk oturum, bağlayıcı/plugin açma kapama konularında oku.
---

# Tempo ve bağlam

Hedef: haftalık limite tam 7. günde, tercihen boşluk kalarak varmak. Çocuk oturum, subagent, worktree, `/loop`, `/goal` ve cloud routine her tetikte tam tur yakar; indirim yok.

## Frenler (statusline `7d:x% tempo:y%`)
- **used ≤ tempo:** normal düzen.
- **tempo < used ≤ tempo+10:** paralel işi azalt, kod dışı işi sonnet/haiku'ya ver. Kod işinin modeli ve effort'u düşmez: düşük kalite yeniden iş çıkarır, kota geri gelmez.
- **used > tempo+10 (FREN):** kendiliğinden yeni çocuk oturum, `/loop`, `/goal`, paralel worktree açma; başlamış işi bitir. Büyük yeni işten önce kota durumunu ve reset zamanını tek satırla söyle; kullanıcı isterse yap.
- `5h:` %80 üstündeyse büyük iş başlatma; reset bekle.
Codex/agy frende de yalnız kullanıcı isterse devreye girer (bkz. `model-secimi`).
- **Tempo düğmesi:** hub satırındaki `tempo açık/kapalı` düğmesi ya da `/tempo` bayrak dosyası `~/.claude/armada/tempo-kapali`'yı oluşturur/siler. Kapalıyken statusline `7d:x% reset:.. tempo:kapalı` yazar; FREN uyarısı, armada önerisi, kovan freni ve cache-tax FREN'i susar. 5h %80 kuralı kalır.
- `/tasks` zamanlanmış görevleri ve loop uyanışlarını gösterir, durdurur (2.1.329+): FREN'e girince açık loop kalmasın.
- Aynı anda çalışan subagent tavanı artık 64 (`CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`); yelpaze açarken sayıyı işe göre sen seç.

## Bağlam tabanı ve compact
- İlk tur tabanı 100-110k, compact sonrası taban 105-136k (2026-12-02 taraması; worker/subagent da 100k civarı, eski 55-80k bilgisi geçersiz). `opus`/`sonnet` doğal 1M pencereli; `autoCompactWindow` compact'ın tetiklendiği doluluk, model penceresini aşamaz. Kit: max100'de ayar yok = Anthropic'in modele göre ayarladığı `auto` (1M modelde 400k), pro20 250k. `/autocompact` kaydı modele özeldir ve genel ayarı ezer. Pencere dolmasın diye işi bölme; konu değişince `/clear` yine iyi.
- Eşik formülü: `autoCompactWindow ≥ compact sonrası taban + 40k`. Altında kalırsa thrash.
- Thrash belirtisi: her turda (ya da birkaç turda bir) compact, "Autocompact is thrashing", çocuk "susuyor". 2026-11-12..12-02: 200k'da 1.166 auto-compact. Görünce: armada denetim bandındaki compact sayısına bak, oturumu DEVIR'le kapat, yeni oturum aç; pencereyi elle düşürme.
- Ajan tanımında `autoCompactWindow` pencereyi yalnız düşürür; aynı kural yüzünden worker'larda ayar yok.
- Büyük iş öncesi `/context` bak; artık ucuz (sonraki turlarda tam grid modele gitmiyor).
- Desktop'ta 200k üstünde boşta kalan oturum kendiliğinden özetlenir (idle compaction). Kalıcı orkestratörde ara vermeden DEVIR'i güncel tut.
- Compact ana oturumda tetiklendiyse önce DEVIR'i güncelle, sonra devam. Çocukta tetiklendiyse çocuk kalanı brief'e yazar, iş yeni çocuğa devredilir. Manuel `/compact <korunacak>` ara vermeden önce yapılır, dönüşte değil.
- Yanlış çıktıyı düzeltme mesajıyla uzatma: Esc Esc (rewind) + düzeltilmiş prompt. Küçük istekleri birleştir. Soru için `/btw`, hızlı komut için `!`.

## Talep üzerine aç (tabanı şişirme)
- `profiles/*.json` → `deniedMcpServers` (URL ile; ad değişse de tutar) içine yazılan bağlayıcı tüm oturumlarda kapanır; gerektiğinde `~/.claude/settings.json`'dan o satırı sil, iş bitince geri koy (denylist her kapsamdan birleşir, proje ayarı açamaz).
- Varsayılan KAPALI tut (elle), ör. Claude Docs, Three.js bağlayıcıları; cloudflare/watch/frontend-design plugin'leri. Bağlayıcıyı yalnız gereken çocukta aç (`set_session_connector_enabled`) ve iş bitince kapat: açmak yeni oturumların varsayılanını da değiştirir. Plugin'i proje `.claude/settings.json` → `enabledPlugins` ile aç.
- Büyük skill (cinematic-director, humanizer…) ve kare/görsel analizi çocuk oturumda değil subagent'ta yapılır; çıktı dosyaya yazılır, çocuk yalnız dosyayı okur. Çağrılan skill oturum boyunca her compact'ta yeniden eklenir.
- Skill ve MCP biriktirme: yalnız gerekli olan yüklü kalır. MCP kod tabanı dışıyla etkileşim içindir; en iyi pratikler skill olur. MCP sunucuları artık skill de getirir: taban denetiminde onları da say.

## Kesilen çocuk
Orkestratör her uyanışta `list_sessions {"linked": true}` ile çocuklara bakar; hatada/durmuş olana `SendMessage` ile "kaldığın yerden devam" der. `DEVIR.md`'yi yalnız orkestratör yazar; çocuk her kilometre taşında kendi iş notunu (paylaşılan not klasörü) ve bitişte raporunu verir. Kesilirse yeni çocuk bu nottan devralır.
