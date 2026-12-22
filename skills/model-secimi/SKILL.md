---
name: model-secimi
description: İş delege etmeden önce (subagent, start_session, Workflow, çocuk oturum) ya da modeli/effort'u seçerken oku. Hangi işin haiku, sonnet, opus'a gideceğini, ucuz modele verilmeyecek işleri ve Codex/agy (ikinci/üçüncü kota) kuralını içerir.
---

# Model seçimi

Amaç: haftalık limit aynı kalırken 2-3 kat iş. Kaliteden ödün verilmez: sınıflandırma yanlışsa yukarı çık.

## Ne zaman delege edilir
Bağlamı kurulu olan işi ana oturum kendisi yapar, kaç dosyaya dokunduğu önemli değil. Delege etmek cevabı iyileştirmez; tam yeni bağlam yakar ve çok ajanlı çalışma ~15x token tüketir. Delege etmenin üç nedeni: paralel bağımsız iş, gürültülü çıktı (uzun log/test, geniş tarama), yazanın gerekçesini görmemiş bağımsız review. Orkestratörde görev çocuk oturuma (`start_session`) gider; model aynı tabloyla seçilir.

## Tablo
| Model | İşler |
|---|---|
| `haiku` | Tek dosyada mekanik dönüşüm: yazım/format, sabit yeniden adlandırma, JSON/CSV biçimlendirme, dosya listeleme, kısa özet, etiketleme, log ayıklama. Örnek: "test log'undan yalnız FAIL satırları", "bu 40 commit'i feat/fix/chore diye etiketle". |
| `sonnet` (medium) | Kod dışı işçi: keşif/haritalama, tarayıcı doğrulaması, dokümantasyon, test/build çalıştırıp raporlama, bağımlılık yükseltme, yarım kalan işin devri. |
| `opus` (medium) | **Kod yazan/değiştiren her iş** (kullanıcı tercihi: kodda opus medium, sonnet medium'dan belirgin iyi): özellik, hata düzeltme, refactor, kod review, test yazımı, UI kodu. Mevcut kodda hata düzeltme, mimari, güvenlik/para, nedeni bilinmeyen hata avı ve doğrulamanın önemli olduğu iş: `high`. |
| `fable` | Opus `high`da da yetmeyen en zor akıl yürütme ve uzun soluklu iş; orkestrasyon, spec, sentez (yalnız Fable erişimi olan planda). |

## Kurallar
- Kod dışı, geri alınabilir işte ucuz modelle başla. Çıktı kötüyse önce verdiğin bağlama bak; dosya/test atlanmışsa effort'u, bağlam tamken sonuç yanlışsa modeli bir kademe yükselt.
- Ucuz modele **verme**: kriptografi/kimlik doğrulama, para/puan hesabı, veri kaybı riski olan migration, mimari refactor, nedeni bilinmeyen hata avı.
- Worker prompt'u: amaç ve nedeni, kabul kriteri, dokunulmayacaklar, bilinen giriş noktaları. Sonucu tarif et, adımları değil; bildiğin teşhisi "kontrol et" diye ver, kural diye değil. Görsel işte hedef kaliteyi açıkça iste ("görsel olarak daha iyi yap", kaçınılacak stiller adıyla).
- Tasarruf kodu ucuzlatarak değil, kod dışı işi sonnet/haiku'ya vererek yapılır. `medium` başlangıçtır, tavan değil. `CLAUDE_CODE_SUBAGENT_EFFORT=medium` (profil): effort belirtmeyen subagent da medium koşar.
- Paralel keşif (`Explore`/investigator) `sonnet`.
- Workflow'da `effort` işe göre: mekanik aşamada `low`, yalnız en zor verify/judge aşamasında yüksek. Ana oturum opus, effort=medium (profil); zor iş için `/effort high`. `/effort` kaydı modele özeldir: yeni model sürümünde eski kayıt taşınmaz. Kesilen workflow yeniden başlatılmaz, `/workflows` içinde `p` ile sürdürülür.

## Codex ve agy (ek kotalar): yalnız kullanıcı isterse
Kullanıcı açıkça "codex" derse mekanik iş, test, doküman, bağımsız review `codex-worker` skill'iyle Codex CLI'ye gider. "agy / antigravity / gemini" derse `agy-worker` (eski `gemini` CLI girişi ölü). Kullanıcı istemedikçe işçi Claude ajanlarıdır (yukarıdaki tablo).
