<!-- durum: aktif -->
# Gözden geçirme kaydı

Ayla eskiyen bilgi. Satırın tarihi 30 günü geçerse `install.ps1 -Check` `gozden-gecir` der.
Doğruladıktan sonra yalnız son sütundaki tarihi güncelle. Kaynak dosyaların metni değişmez.

| Bilgi | Nerede | Şu anki değer | Son doğrulama |
|---|---|---|---|
| Model takma adları (haiku/sonnet/opus/fable), "Sonnet 5.5" etiketi | CLAUDE.global.md | sonnet = Sonnet 5.5 | 2026-11-01 |
| `gpt-6-astra` ve Codex komutları | skills/codex-worker | kayıt | 2026-11-01 |
| agy model tablosu ("agy models") | skills/agy-worker | agy models, 2026-10-08 | 2026-10-08 |
| model, effort, autoCompactWindow (plan başına) | profiles/*.json | ana oturum opus, medium; max100 300k, pro20 250k; deniedMcpServers 5 bağlayıcı | 2026-12-02 |
| `rate_limits.seven_day` / `five_hour` alanları | statusline-pace.ps1 | kayıt | 2026-11-01 |
| Research MCP adresleri (context7, deepwiki) | install.ps1 | kayıt | 2026-11-01 |
| uv araçları (markitdown, whisper-ctranslate2) | install.ps1 | kayıt | 2026-11-01 |
| Codex/agy kota satırı ayrıştırma (`parseCodexLine`) | mods/armada | kayıt | 2026-11-01 |
| `claude-code` mod API'si | mods/armada | kayıt | 2026-11-01 |
| Haiku 5.5: `claude-haiku-5-5`, 1M bağlam, $0.10/$0.50 MTok (yalnız ≤100K istem; üstü $0.50/$2.50) | CLAUDE.global.md | resmi fiyat/model sayfası, 2026-11-01 | 2026-11-01 |
| `idleCompaction` (varsayılan true, ≥200k token, ~1 sa boşta; v2.1.290+) ↔ cache-tax | README.md, mods/cache-tax | öneri bekliyor; settings şeması ayrıca doğrulanmadı | 2026-11-01 |
