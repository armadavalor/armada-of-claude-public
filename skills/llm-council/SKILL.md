---
name: llm-council
description: Kullanıcı "konsey", "council", "modellere danış", "Fable/Opus/Codex ne der" gibi bir çok-model danışması isterse oku. llm-council modunun /council komutunu ve mcp__llm-council__convene aracını anlatır.
---

# LLM konseyi

Bir soruyu birkaç modele birlikte danışıp ortak karar çıkarır. Her şey bu oturumda çalışır; kullanıcı sağdaki **Konsey · yuvarlak masa** panelinde canlı izler. Ayrı pencere açılmaz.

## Ne zaman
Yalnız kullanıcı açıkça konsey/council/çok-model görüşü isterse. Kendiliğinden toplama: her toplantı birkaç modelin 3+ tur çağrısıdır.

## Nasıl
- Kullanıcı kendisi yazabilir: `/council <konu>`. Boş `/council` paneli açar ya da kapatır.
- Durdurma: `/council dur` ya da paneldeki **Durdur** düğmesi; çalışan üye süreçleri kapanır, masa temizlenir.
- Codex üyesi boş geçici dizinde, dosya okuma yasağıyla sarılı istemle çalışır.
- Sen başlatacaksan `mcp__llm-council__convene` aracını `{ "topic": "<soru + gerekli bağlam>" }` ile çağır (ToolSearch ile yükle). Araç hemen döner; karar bitince ayrı bir mesajla sana gelir. Kararı, karşı görüşleri ve güveni kısaca aktar.
- Konuya bağlamı koy: üyeler konuşmayı görmez, yalnız `topic` metnini görür.

## Toplantı ayarları (parametre ver, dosya DÜZENLEME)
Süre, effort ve üye seçimi **toplantı başınadır**: araç argümanı ya da `/council` bayrağı olarak verilir. Bunlar için `council.config.json`'u ya da mod dosyalarını düzenleme; yeniden başlatma gerekmez. (Mod dosyası düzenlemek modu yeniden yükler ve süren toplantıyı keser.)
- `minutes` (1-30): verilmezse tek çapraz-değerlendirme turu. Verilirse bütçe kaldıkça ek tur (en çok 4); bütçe bitince ya da görüşler yakınsayınca (herkes aynı görüşü birinci sıralarsa) başkan sentezler. Bütçenin %30'u başkana ayrılır; her çağrının zaman aşımı kalan bütçeden çıkar (tek çağrı en çok 10 dk).
- `effort` (low|medium|high|xhigh|max, varsayılan high): Claude'a `effort` olarak, Codex'e `model_reasoning_effort` olarak, modelin desteklediği en yakın düzeyle gider.
- `members`: konfig id'si (`sol`, `astra`, `terra`, `fable`, `opus`) ya da TAM model adı (`gpt-6-luna`, `claude-sonnet-5-6`); `"opus:xhigh"` gibi üye başına effort. Konfig dışı model o toplantıya geçici üye olur. `"codex"` = Codex listesindeki ilk (en güçlü) model; kullanıcı belirli bir Codex modeli kastediyorsa tam adını kullan. Güncel ad listesi araç açıklamasında ve `/council --yardim`'da (Codex listesi `~/.codex/models_cache.json`'dan canlı okunur).
- Örnek araç çağrısı: `{ "topic": "…", "minutes": 10, "effort": "xhigh", "members": ["astra", "opus"] }`.
- Örnek komut: `/council --dk 10 --effort xhigh --uyeler astra,opus <konu>`. Bayraklar konudan önce gelir.

## Protokol (karpathy/llm-council + revizyon)
1. Bağımsız görüş: her üye ayrı yazar, sonunda GÜVEN.
2. Anonim çapraz değerlendirme: herkes "Görüş A/B…" etiketli görüşleri eleştirir, revize görüş ve FINAL RANKING yazar.
2'. `minutes` verildiyse ek turlar: üyeler bir önceki turun revize görüşlerini aynı anonim biçimde yeniden değerlendirir.
3. Başkan sentezi (Fable; yoksa ilk Claude): Karar · Gerekçe · Karşı görüşler · Güven %.

Hata veren ya da zaman aşan üye düşer, konsey sürer. Tek ses kalırsa 2. aşama atlanır.

## Üyeler ve dosyalar
- Üyeler: `kit/mods/llm-council/council.config.json`. KALICI üye eklemek için (kullanıcı isterse) listeye nesne ekle: `via` = `model` (Claude alias: fable/opus/sonnet), `codex` (Codex CLI) ya da `ollama` (yerel); `model: "auto"` toplantı anında en güçlü erişilebileni seçer.
- Her toplantı: `kit/mods/llm-council/runs/<id>/events.jsonl` (tüm olaylar) ve `result.md` (karar).
