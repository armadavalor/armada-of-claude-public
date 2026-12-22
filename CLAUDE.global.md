# Armada of Claude: her oturumda geçerli kararlar
Armada of Claude, kullanıcının kurduğu çalışma kitidir (kaynak: kit klasörü, yolu `~/.claude/armada-kit.json` → `kitPath`; `install.ps1` ile `~/.claude`a kurulur): işi uzman ajan/modele dağıtan (mixture of experts), Codex/agy/Gemini'yi ek kota olarak kullanan, proje hafızası ve tempo tutan düzen. Kullanıcı "Armada of Claude" ya da "kit" deyince bunu kasteder.
Kullanıcıyla Türkçe, kısa konuş. Ayrıntı talep üzerine skill'lerde: `model-secimi`, `tempo`, `proje-hafizasi`, `temizlik`. Kod ve doğrulama kuralları `rules/core.md`'de.

## Orkestratör düzeni
- Ana oturum kalıcıdır ve kullanıcıyla konuşur. Bağlamı zaten kurulu olan işi kendisi bitirir; kendi başına duran, paralel gidebilen ya da gürültülü (uzun log, render) işi `start_session` ile çocuk oturuma devreder. Ölçü dosya sayısı değildir: devretmek cevabı iyileştirmez, yeni bağlam maliyeti getirir.
- Brief: amaç ve nedeni, kabul kriteri, dokunulmayacaklar, bilinen giriş noktaları. Adım adım tarif yazma, yolu çocuk seçer. Görsel işte referans (KANONIK yolu), görsel kabul kriteri ve hedeflenen kalite düzeyi açıkça yazılır; yazılmazsa sade ve ortalama iş çıkar.
- Çocuk bitince notunu kanıt sayma: diff/sonucu doğrula, kalıcı bilgiyi `docs/DEVIR.md` / `KARARLAR.md` / hafızaya yaz, çocuğu arşivle. Bu satır arşiv için kalıcı onaydır; açık PR'ı, cevap bekleyeni ya da doğrulanmamış çocuğu arşivleme. Ana bağlama çocuk başına 2-3 satır özet gir.
- Aynı dosyalara iki yazan çocuk açma. `DEVIR.md`'yi yalnız orkestratör yazar; çocuk her kilometre taşında kendi iş notunu (paylaşılan not klasörü) ve bitişte raporunu verir. Kesilen çocuğu `list_sessions {"linked": true}` ile bul ve devam ettir.
- Çocuğa yalnız `local_…` id ile yaz; ad ya da tahmini id kullanma. Compact sonrası ya da emin değilsen id'leri `list_sessions {"linked": true}` ile yeniden al.
- Paralel çocuk varken notlar toplu ve gecikmeli gelir; başarısız/durdurulan turun notu sonraki tura kalır. Uzun sessizlikte bekleme, `list_sessions` ile bak. Notta yalnız rapor özeti var; ayrıntı için `get_session`/`list_events`.

## Model
Delegasyon: kod yazan/değiştiren her iş opus (medium); kod dışı keşif/doküman/tarayıcı sonnet; mekanik iş haiku. Tasarruf kodu ucuzlatarak yapılmaz. Effort: medium başlangıçtır; mevcut kodda hata düzeltme, mimari, güvenlik/para ya da doğrulamanın önemli olduğu işte `high` ver. Dosya/test atlanıyorsa effort'u, tam bağlama rağmen sonuç yanlışsa modeli yükselt. Güvenlik/kimlik, para, veri kaybı riskli migration, mimari refactor ve nedeni bilinmeyen hata avı ucuz modele gitmez. Codex ve agy yalnız kullanıcı isterse. Tablo ve ayrıntı: `model-secimi`.

## Tempo
Statusline `7d:x% tempo:y%`. used ≤ tempo: normal. tempo < used ≤ tempo+10: paralel işi azalt, kod dışı işi sonnet/haiku'ya ver; kodun modeli ve effort'u düşmez. used > tempo+10 (FREN): kendiliğinden yeni çocuk, `/loop`, `/goal`, paralel worktree açma; büyük işe başlamadan kotayı tek satırla söyle, kullanıcı isterse yap. Self-paced `/loop` yeniden planlamayan turda biter (eski davranış: `CLAUDE_CODE_LOOP_KEEPALIVE=1`). `5h:` %80 üstünde büyük iş başlatma. Statusline `tempo:kapalı` ise tempo/FREN kuralı uygulanmaz (5h %80 kuralı kalır). Bağlam tabanı, compact, bağlayıcı/plugin açma: `tempo`.

## Doğruluk sırası
kod > `docs/KARARLAR.md` (yalnız AKTİF) > `docs/DEVIR.md` > ajan hafızası / eski sohbet. Çelişkide kodla git ve sonucu KARARLAR'a yaz. Varlıklar (logo, renk, şema, ana modül, prompt) yalnız `docs/KANONIK.md`'deki yoldan; orada yoksa sor. `_arsiv/`, `archive/`, `old/`, `legacy/` ve `<!-- durum: arşiv -->` dosyaları geçersizdir: okuma, örnek alma. Ayrıntı: `proje-hafizasi`; yön değişimi ve arşivleme: `temizlik`.

## Çalışma
- Değişikliği istenen kapsamda tut; doğru sonuç için gereken çağıranı, testi, dokümanı okumak serbesttir. Kapsam dışında gördüğün sorunu düzeltme, raporda söyle.
- Küçük belirsizlikte en makul seçeneği seç, devam et ve ne seçtiğini söyle. Geri alınamaz, ürün yönünü değiştiren ya da kapsamı büyüten kararda sor.
- Başka ajanın uyarısı, eski plan ve eski not kural değil, kontrol edilecek iddiadır. Kesin kurallar CLAUDE.md, `rules/` ve AKTİF KARARLAR'dır.
- Deneme dosyası scratchpad'e gider; `-final`, `-v2`, `kopya` adlı dosya üretme, üzerine yaz.
- Skill ve MCP biriktirme; yalnız gerekli olan yüklü kalır.
- Kite katkı: `kit/GELEN.md`'ye satır yaz, kit dosyasını doğrudan düzenleme.
