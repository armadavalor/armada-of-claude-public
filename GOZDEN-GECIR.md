<!-- durum: aktif -->
# Gözden geçirme kaydı

Ayla eskiyen bilgi. Satırın tarihi 30 günü geçerse `install.ps1 -Check` `gozden-gecir` der.
Doğruladıktan sonra yalnız son sütundaki tarihi güncelle. Kaynak dosyaların metni değişmez.

| Bilgi | Nerede | Şu anki değer | Son doğrulama |
|---|---|---|---|
| Model takma adları (haiku/sonnet/opus/fable) | CLAUDE.global.md, model-secimi, llm-council `CLAUDE_MODELS` | opus = 5.6, sonnet = 5.6, haiku = 5.5, fable = 5.2 (platform models overview) | 2026-12-22 |
| Prompt rehberi (yeni model kuralları gevşetiyor mu) | CLAUDE.global.md, rules/core.md, agents/ | Opus/Sonnet 5.6 rehberi + Claude Code best-practices "What you can stop doing" | 2026-12-22 |
| Codex Sol/Astra serilerinin son sürümü | skills/codex-worker, mods/llm-council | `gpt-6.2-sol`, `gpt-6.3-astra` (models_cache.json) | 2026-12-22 |
| agy model tablosu ("agy models") | skills/agy-worker | agy models, 2026-10-08 | 2026-10-08 |
| model, effort, autoCompactWindow (plan başına) | profiles/*.json | ana oturum opus, model varsayılanı medium; max100 auto (400k), pro20 250k | 2026-12-22 |
| `rate_limits.seven_day` / `five_hour` alanları | statusline-pace.ps1 | kayıt | 2026-11-01 |
| Research MCP adresleri (context7, deepwiki) | install.ps1 | kayıt | 2026-11-01 |
| uv araçları (markitdown, whisper-ctranslate2) | install.ps1 | kayıt | 2026-11-01 |
| Codex/agy kota satırı ayrıştırma (`parseCodexLine`) | mods/armada | kayıt | 2026-11-01 |
| `claude-code` mod API'si | mods/armada | kayıt | 2026-11-01 |
| Haiku 5.5: `claude-haiku-5-5`, 1M bağlam, $0.10/$0.50 MTok (yalnız ≤100K istem; üstü $0.50/$2.50) | CLAUDE.global.md | resmi fiyat/model sayfası, 2026-11-01 | 2026-11-01 |
| `idleCompaction` (varsayılan true, ≥200k token, ~1 sa boşta; v2.1.290+) ↔ cache-tax | README.md, mods/cache-tax | öneri bekliyor; settings şeması ayrıca doğrulanmadı | 2026-11-01 |
