---
name: model-secimi
description: İş delege etmeden önce (subagent, start_session, Workflow, çocuk oturum) ya da modeli/effort'u seçerken oku. Hangi işin haiku, sonnet, opus'a gideceğini, ucuz modele verilmeyecek işleri ve Codex/agy (ikinci/üçüncü kota) kuralını içerir.
---

# Model seçimi

Amaç: haftalık limit aynı kalırken 2-3 kat iş. Kaliteden ödün verilmez: sınıflandırma yanlışsa yukarı çık.

## Ne zaman delege edilir
Ana oturum küçük işi (≤~3 dosya, net kapsam) kendisi yapar; delege etmek tam yeni bağlam yakar ve çok ajanlı çalışma ~15x token tüketir. Subagent izolasyon içindir: paralel bağımsız iş, gürültülü keşif (çok dosya, uzun log/test çıktısı) ya da ana bağlamı korumak gereken büyük iş. Orkestratörde görev çocuk oturuma (`start_session`) gider; model aynı tabloyla seçilir.

## Tablo
| Model | İşler |
|---|---|
| `haiku` | Tek dosyada mekanik dönüşüm: yazım/format, sabit yeniden adlandırma, JSON/CSV biçimlendirme, dosya listeleme, kısa özet, etiketleme, log ayıklama. Örnek: "test log'undan yalnız FAIL satırları", "bu 40 commit'i feat/fix/chore diye etiketle". |
| `sonnet` (medium) | Kod dışı işçi: keşif/haritalama, tarayıcı doğrulaması, dokümantasyon, test/build çalıştırıp raporlama, bağımlılık yükseltme, yarım kalan işin devri. |
| `opus` (medium) | **Kod yazan/değiştiren her iş** (kullanıcı tercihi: kodda opus medium, sonnet medium'dan belirgin iyi): özellik, hata düzeltme, refactor, kod review, test yazımı, UI kodu. Mimari, güvenlik/para, nedeni bilinmeyen hata avında da opus; yalnız bunlarda gerekirse `high`. |
| `fable` | Orkestrasyon, spec, kullanıcıyla iletişim, sentez (yalnız Fable erişimi olan planda). |

## Kurallar
- Hata maliyeti düşük ve geri alınabilir işte ucuz modelle başla; çıktı belirsiz, eksik ya da spec'e uymuyorsa bir kademe yukarı çık ve nedenini bir cümleyle söyle.
- Ucuz modele **verme**: kriptografi/kimlik doğrulama, para/puan hesabı, veri kaybı riski olan migration, mimari refactor, nedeni bilinmeyen hata avı.
- Worker prompt'u çok somut olsun: dosya yolları + kabul kriteri + dokunulmayacaklar. Spec yoksa önce orkestratör spec yazar, sonra opus uygular.
- Tasarruf kodu ucuzlatarak değil, kod dışı işi sonnet/haiku'ya vererek ve effort'u `medium`da tutarak yapılır. `CLAUDE_CODE_SUBAGENT_EFFORT=medium` (profil): effort belirtmeyen subagent da medium koşar.
- Paralel keşif (`Explore`/investigator) `sonnet`.
- Workflow'da `effort` işe göre: mekanik aşamada `low`, yalnız en zor verify/judge aşamasında yüksek. Ana oturum opus, effort=medium (profil); zor tek iş için `/effort high`, sonra geri.

## Codex ve agy (ek kotalar): yalnız kullanıcı isterse
Kullanıcı açıkça "codex" derse mekanik iş, test, doküman, bağımsız review `codex-worker` skill'iyle Codex CLI'ye gider. "agy / antigravity / gemini" derse `agy-worker` (eski `gemini` CLI girişi ölü). Kullanıcı istemedikçe işçi Claude ajanlarıdır (yukarıdaki tablo).
