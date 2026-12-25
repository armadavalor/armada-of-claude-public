# Armada of Claude

*[English](README.md)*

Taşınabilir Claude Code kurulum kiti. Tek kurulum, düz bir `~/.claude`'u çalışan bir ortama çevirir:
ayarlar ve plan profilleri, kurallarıyla global `CLAUDE.md`, haftalık kota "tempo" statusline'ı, modele göre
yönlenen işçi alt ajanlar, proje hafızası ve arşiv düzeni, ve modlar (panel, cache uyarısı, ders kaydı,
alt ajan paneli, çok modelli konsey ve diğerleri).

Kitte kimsenin makinesine bağlı bir şey yoktur. Proje yolları, panelin izlediği projeler, plan profili ve isteğe
bağlı entegrasyonlar **senin** kurulumundan gelir; kurulumda ya da sonra girersin.

> Kitin dili İngilizcedir (kurallar, skill'ler, komutlar, panel). Claude yine senin yazdığın dilde cevap verir.

## Gereksinim
- Claude Code **2.1.354** ya da yenisi (`install.ps1 -Check` eskisinde uyarır).
- Windows: Windows PowerShell 5.1 ya da PowerShell 7. macOS/Linux: PowerShell 7 (`brew install powershell`).
- `git`. İsteğe bağlı: `node` (`rea` için ≥ 24.22.1), `uv` (araştırma CLI'leri), `python` (video aracı), Codex CLI.

## Kurulum
Planına uyan profili seç. Önce her zaman `-DryRun` ile bak.
```powershell
pwsh ./install.ps1 -Profile max100 -DryRun   # Claude Max ($100/$200): ne değişeceğini göster
pwsh ./install.ps1 -Profile max100
pwsh ./install.ps1 -Profile pro20            # Claude Pro ($20)
```
- `-KeepClaudeMd` mevcut global `CLAUDE.md`'ni korur.
- Her kurulum değiştirdiğini `~/.claude/archive/kit-backup-<tarih>/` altına yedekler; `-Rollback` geri yükler.
- Kit kendi yerini `~/.claude/armada-kit.json` (`kitPath`) içine yazar; istediğin klasöre klonlayabilirsin.
- Ayarların `~/.claude` dışındaysa `CLAUDE_CONFIG_DIR` dikkate alınır.

Sonra Claude Code'u yeniden başlat. İlk cevaptan sonra statusline `7d:x% tempo:y%` gösterir.

## Kendine göre ayarla
| Ne | Nereden |
|---|---|
| Panelde görünen projeler | `claude plugin configure armada@inline` → `projects` = `Ad=Yol,Ad=Yol` (ör. `MyApp=C:/dev/myapp`) ya da paneldeki **+** düğmesi |
| Plan / model / effort / auto-compact | `-Profile max100` ya da `pro20` (`profiles/*.json`) |
| İsteğe bağlı modlar | eklemek için `-Mods hive,armada-theme`, çıkarmak için `-Remove <mod>` |
| Konsey üyeleri | `mods/llm-council/council.config.json` (varsayılan yalnız Claude; Codex ya da yerel Ollama üyesi eklenebilir) |
| Codex oturum yolu | `CODEX_HOME` ya da `~/.codex` |
| Kendi araç notların | `~/.claude/tools/<araç>.md` (kit dışı, bkz. `skills/tool-routes`) |

Her projede bir kez, o repoda açılan oturumda: `/init-memory <projenin yönü, tek cümle>` proje hafızasını kurar
(`docs/HANDOFF.md`, `DECISIONS.md`, `CANONICAL.md`, `LESSONS.md`, `_archive/`, pre-commit kapısı).

## İçerik
| Yol | Ne yapar |
|---|---|
| `CLAUDE.global.md` → `~/.claude/CLAUDE.md` | Orkestratör düzeni, model yönlendirme, tempo, doğruluk sırası |
| `rules/core.md` | Her ajan için kod, güvenlik, doğrulama, git ve token disiplini |
| `statusline-pace.ps1` | `7d:kullanım% tempo:geçen%` + `5h:` + `ctx:`; kullanım zamanın 10 puan önüne geçerse kırmızı `BRAKE` |
| `agents/worker-{haiku,sonnet,opus}.md` | Model tablosunu uygulayan alt ajanlar |
| `profiles/*.json` | Plan başına settings.json katmanı |
| `skills/` | model seçimi, tempo, proje hafızası, temizlik, araştırma yönlendirici, Codex/agy işçileri, tersine mühendislik, video, videodan öğrenme, konsey, grilling, anti-slop |
| `project-memory/project-memory.ps1` | `init` (proje hafızası kur) ve `check` (sıfır token sağlık taraması) |
| `templates/` | proje `CLAUDE.md`, `AGENTS.md`, hafıza iskeleti |
| `mods/` | `CLAUDE_CODE_PLUGIN_DIRS` ile yüklenen Claude Code modları |
| `tracking/` | isteğe bağlı günlük Claude yenilik takipçisi (zamanlanmış görev, yalnız önerir) |
| `INBOX.md` | katkı kutusu: başka projelerdeki oturumlar kiti doğrudan düzenlemez, buraya satır ekler |
| `REVIEW.md` | eskiyen tarihli bilgiler; `-Check` 30 günü geçen satırı işaretler |

## İkinci Claude hesabı (isteğe bağlı)
CLI üzerinden bir hesap daha bağlayabilirsin: masaüstü uygulaması ana hesabında kalır, terminalde öbür hesaba girersin
(`claude auth login`). Hangi plan olduğu fark etmez; aynı kurumdaki iki koltuk
tek hesap sayılır.
- Panel o hesabın kota kartını kendiliğinden gösterir. Tek hesapta kart çıkmaz.
- İş devretmek için `templates/optional/second-account` klasörünü `~/.claude/skills/second-account` altına kopyala, yeni oturum
  aç ve "use the second account" de. Kopyalamadıkça hiçbir şey yapmaz.

## Modlar
Her zaman kurulur: `armada` (panel, `/hub`, `/handoff`, `/check`, `/init-memory`, `k` ile komut rehberi), `cache-tax`
(soğumuş prompt cache'e göndermeden önce uyarır), `reflect` (düzeltmeyi `docs/LESSONS.md`'ye ders olarak
kaydetmeyi önerir), `savvy` (alt ajan paneli), `hardware` (canlı donanım paneli, Windows), `ponytail-fold`,
`llm-council` (`/council <konu>`: birkaç model tartışır, başkan özetler).

İsteğe bağlı: `hive` (kota bilen 7/24 iş döngüsü; proje kuralları `.claude/hive.json`), `armada-theme` (tema).
Varsayılan kapalı: `blast-radius` (yıkıcı komutu durdurur, kaybedilecekleri listeler).

Mod doğrulama: `claude plugin validate mods/<mod>`; birim testler: `pwsh scripts/test-all.ps1`.

## Bakım
| Komut | Ne yapar |
|---|---|
| `install.ps1 -Check [-Json] [-Test]` | kit ile `~/.claude` arasında sıfır token fark raporu; `-Test` tüm testleri de koşar |
| `install.ps1 -Sync [-DryRun]` | tek yönlü farkları iki yöne eşitler; çakışmaya dokunmaz |
| `install.ps1 -Pull [-Include a,b]` | canlıdaki değişiklikleri kite geri alır |
| `install.ps1 -Rollback [-BackupDate yyyyMMdd]` | yedeği geri yükler, kit modlarının kaydını siler |

Kitin uyguladığı temel kurallar: bağlamı kurulu işi ana oturum bitirir; paralel ya da gürültülü iş, adımları değil amacı
anlatan bir brief'le çocuk oturuma gider; okumak serbest, değişiklik kapsamda kalır; kod işi opus'a, kod dışı iş
sonnet'e, mekanik iş haiku'ya; Codex/agy yalnız sen isteyince.

## Kaldırma
`install.ps1 -Rollback` ya da `~/.claude/archive/kit-backup-<tarih>/` içindekileri geri kopyala ve
`~/.claude/settings.json` içindeki `CLAUDE_CODE_PLUGIN_DIRS`'ten kit girdilerini sil.

## Lisans
MIT, bkz. `LICENSE`. `SOURCE.md` taşıyan üçüncü taraf skill'ler kendi özgün lisanslarını korur.
