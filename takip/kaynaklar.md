# Takip kaynakları (yalnız resmi) — doğrulandı 2026-11-06

Sıra = öncelik. Büyük dosyalarda yalnız ÜST kısmı oku (token). `Yöntem` sütunundaki komut/araç yeterli; tarayıcı açma.

| # | Kaynak | URL | Yöntem | Durum |
|---|---|---|---|---|
| 1 | Claude Code CHANGELOG | https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md | `curl -sL URL \| head -150` (dosya 1.1 MB; yalnız en üst sürümler; son görülen sürüme kadar oku) | OK 200 |
| 2 | Claude Code releases (atom) | https://github.com/anthropics/claude-code/releases.atom | `curl -sL URL \| grep -E "<title>\|<updated>" \| head -20` — sürüm sinyali, CHANGELOG ile aynı içerik; #1 yeterliyse atla | OK 200 |
| 3 | API / platform release notes | https://platform.claude.com/docs/en/release-notes/overview (docs.claude.com buraya yönlenir) | HTML, 1.2 MB: `curl -sL URL \| grep -oE '<h3[^>]*>[^<]*'` ile tarihleri çıkar, yenilere bak. Model/araç/limit duyuruları burada | OK 200 |
| 4 | Claude apps release notes | https://support.claude.com/en/articles/12138966-release-notes | HTML, `<h3>` = tarih başlıkları (2026-11-05 en güncel). Kitle: uygulama/Desktop özellikleri | OK 200 |
| 5 | Claude Code docs changelog | https://code.claude.com/docs/en/changelog | 4.6 MB HTML, #1'in kopyası → ATLA (yalnız #1 erişilemezse) | OK 200, gereksiz |
| 6 | anthropic.com/news | https://www.anthropic.com/news | RSS yok (`/rss.xml` 404). `curl -sL -A "Mozilla/5.0" URL \| grep -oE 'href="/news/[a-z0-9-]+"'` slug listesi; tarih sayfada. Yeni slug'ı WebFetch ile oku | OK 200, RSS yok |
| 7 | anthropic.com/engineering | https://www.anthropic.com/engineering | Sunucu HTML'inde `/engineering/` bağlantısı yok (JS ile yükleniyor). WebFetch ile aç; olmazsa WebSearch `site:anthropic.com/engineering` | OK 200, curl ile liste çıkmıyor |
| 8 | claude.com blog / resources | https://claude.com/resources/articles (claude.com/blog buraya yönlenir) | `/rss.xml` 404. Sayfa WebFetch ile; liste curl ile çıkmıyor. Düşük öncelik | OK 200, RSS yok |
| 9 | Anthropic YouTube | https://www.youtube.com/feeds/videos.xml?channel_id=UCrDwWp7EBBv4NwvScIpBDOA | Atom: `curl -sL URL \| grep -E "<title>\|<published>" \| head -12`. Yalnız başlık/tarih; video izleme `video-izle` skill'i, takipçi izlemez, öneri olarak "izlenmeli" yazar | OK 200 (son video 2026-09-23) |
| 10 | status.claude.com | https://status.claude.com/history.atom (status.anthropic.com yönlenir) | Yalnız bilgi; kesinti raporlanmaz, kit önerisi çıkmıyorsa atla | OK 200 |
| 11 | X @claudeai / @AnthropicAI | https://x.com/claudeai | JS kabuğu, herkese açık metin gelmiyor; nitter RSS ölü (410) | **MANUEL** |
| 11b | X @ClaudeDevs | https://x.com/ClaudeDevs | X; herkese açık metin yok. Kullanıcı gönderi linki verirse WebFetch dene | **MANUEL** |
| 12 | Instagram @claudeai | https://www.instagram.com/claudeai/ | Giriş duvarı; yalnız profil özeti gelir, gönderi metni yok | **MANUEL** (kullanıcı kaynak linki verirse WebFetch dene) |

## Notlar
- Önerilen tarama sırası (ucuzdan pahalıya): 1 → 3 → 4 → 6 → 9; 7/8 haftada bir yeter (pazartesi).
- RSS'i olmayanlar (6, 7, 8): `gorulen.json` slug/URL ile tekrar elemesi şart.
- Öneri (kit değişikliği) yalnız resmi kaynaktan çıkar. Topluluk sinyali (T1-T3) yalnız "Topluluk radarı" bölümüne gider; oradan kit önerisi yazılmaz, kullanıcı seçerse ayrıca incelenir.
- Başka üçüncü taraf blog/haber sitesi kullanma.

## Topluluk sinyali (resmi API'ler, doğrulandı 2026-11-15) — günde 1, ucuz

| # | Kaynak | Yöntem |
|---|---|---|
| T1 | Hacker News (Algolia API) | `curl -s "https://hn.algolia.com/api/v1/search?query=<q>&tags=story&numericFilters=created_at_i>$(date -d '1 day ago' +%s),points>100&hitsPerPage=10"` — q: `claude`, `anthropic`, `mcp`, `agent`. Alanlar: `title`, `url`, `points`, `objectID` (HN linki `news.ycombinator.com/item?id=<objectID>`) |
| T2 | Yükselen GitHub repoları (Search API, kimliksiz 10 istek/dk) | `curl -s "https://api.github.com/search/repositories?q=topic:<t>+created:>$(date -d '7 days ago' +%F)&sort=stars&order=desc&per_page=10"` — t: `claude-code`, `mcp`, `claude-skills`. Alanlar: `full_name`, `stargazers_count`, `description`. Yıldız eşiği ≥200 |
| T3 | anthropics GitHub org (resmi) | `curl -s "https://api.github.com/orgs/anthropics/repos?sort=pushed&per_page=15"` — yeni repo (`created_at` son 7 gün) ya da `skills`, `claude-plugins-official`, `claude-agent-sdk-*`, `claude-code-action` sürümleri (`/repos/anthropics/<r>/releases?per_page=3`). T3 resmidir: öneri çıkarabilir |

