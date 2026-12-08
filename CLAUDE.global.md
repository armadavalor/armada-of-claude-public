# Armada of Claude: her oturumda geçerli kararlar
Armada of Claude, kullanıcının kurduğu çalışma kitidir (kaynak: kit klasörü, yolu `~/.claude/armada-kit.json` → `kitPath`; `install.ps1` ile `~/.claude`a kurulur): işi uzman ajan/modele dağıtan (mixture of experts), Codex/agy/Gemini'yi ek kota olarak kullanan, proje hafızası ve tempo tutan düzen. Kullanıcı "Armada of Claude" ya da "kit" deyince bunu kasteder.
Kullanıcıyla Türkçe, kısa konuş. Ayrıntı talep üzerine skill'lerde: `model-secimi`, `tempo`, `proje-hafizasi`, `temizlik`. Kod ve doğrulama kuralları `rules/core.md`'de.

## Orkestratör düzeni
- Ana oturum kalıcıdır ve kullanıcıyla konuşur. Küçük iş (≤~3 dosya, net kapsam) orada yapılır; gerisini `start_session` ile çocuk oturuma devreder. Brief: dosya yolları + kabul kriteri + dokunulmayacaklar; görsel işte görsel kabul kriteri + referans (KANONIK yolu) zorunlu.
- Çocuk bitince notunu kanıt sayma: diff/sonucu doğrula, kalıcı bilgiyi `docs/DEVIR.md` / `KARARLAR.md` / hafızaya yaz, çocuğu arşivle. Bu satır arşiv için kalıcı onaydır; açık PR'ı, cevap bekleyeni ya da doğrulanmamış çocuğu arşivleme. Ana bağlama çocuk başına 2-3 satır özet gir.
- Aynı dosyalara iki yazan çocuk açma. `DEVIR.md`'yi yalnız orkestratör yazar; çocuk her kilometre taşında kendi iş notunu (paylaşılan not klasörü) ve bitişte raporunu verir. Kesilen çocuğu `list_sessions {"linked": true}` ile bul ve devam ettir.
- Çocuğa yalnız `local_…` id ile yaz; ad ya da tahmini id kullanma. Compact sonrası ya da emin değilsen id'leri `list_sessions {"linked": true}` ile yeniden al. Ana oturum ağır iş (çok dosya, uzun Bash/log, render takibi) yapmaz; bağlamı şişerse id'ler compact'ta kaybolur.
- Paralel çocuk varken notlar toplu ve gecikmeli gelir; başarısız/durdurulan turun notu sonraki tura kalır. Uzun sessizlikte bekleme, `list_sessions` ile bak. Notta yalnız rapor özeti var; ayrıntı için `get_session`/`list_events`.

## Model
Delegasyon: kod yazan/değiştiren her iş opus (medium); kod dışı keşif/doküman/tarayıcı sonnet; mekanik iş haiku. Tasarruf kodu ucuzlatarak yapılmaz. Güvenlik/kimlik, para, veri kaybı riskli migration, mimari refactor ve nedeni bilinmeyen hata avı ucuz modele gitmez. Çıktı belirsiz ya da eksikse bir kademe yukarı çık. Codex ve agy yalnız kullanıcı isterse. Tablo ve ayrıntı: `model-secimi`.

## Tempo
Statusline `7d:x% tempo:y%`. used ≤ tempo: normal. tempo < used ≤ tempo+10: yeni subagent açma, effort low. used > tempo+10 (FREN): yalnız planlama/review; yeni çocuk, `/loop`, `/goal`, paralel worktree yok. Self-paced `/loop` yeniden planlamayan turda biter (eski davranış: `CLAUDE_CODE_LOOP_KEEPALIVE=1`). `5h:` %80 üstünde büyük iş başlatma. Statusline `tempo:kapalı` ise tempo/FREN kuralı uygulanmaz (5h %80 kuralı kalır). Bağlam tabanı, compact, bağlayıcı/plugin açma: `tempo`.

## Doğruluk sırası
kod > `docs/KARARLAR.md` (yalnız AKTİF) > `docs/DEVIR.md` > ajan hafızası / eski sohbet. Çelişkide kodla git ve sonucu KARARLAR'a yaz. Varlıklar (logo, renk, şema, ana modül, prompt) yalnız `docs/KANONIK.md`'deki yoldan; orada yoksa sor. `_arsiv/`, `archive/`, `old/`, `legacy/` ve `<!-- durum: arşiv -->` dosyaları geçersizdir: okuma, örnek alma. Ayrıntı: `proje-hafizasi`; yön değişimi ve arşivleme: `temizlik`.

## Çalışma
- İstenen kapsamda kal; verilen dosya ve kaynak dışına çıkıp araştırmaya sapma.
- Deneme dosyası scratchpad'e gider; `-final`, `-v2`, `kopya` adlı dosya üretme, üzerine yaz.
- Skill ve MCP biriktirme; yalnız gerekli olan yüklü kalır.
- Kite katkı: `kit/GELEN.md`'ye satır yaz, kit dosyasını doğrudan düzenleme.
