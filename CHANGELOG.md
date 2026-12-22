# Değişiklik günlüğü / Changelog

## 1.33
- Opus/Sonnet 5.6 geçişi: eski modeller için yazılmış, yeni modeli kısan kurallar gevşetildi. Okumak serbest, değişiklik kapsamda; küçük belirsizlikte makul olanı seç, devam et, söyle; `medium` effort tavan değil; kota baskısı kod kalitesini düşürmez.
- max100: auto-compact, Bash çıktısı ve workflow boyutu Claude Code varsayılanında. Profilde `null` = anahtarı canlı ayardan sil. En az Claude Code 2.1.354.
- Yeni skill'ler: `armada-izle` (video izleme aracı, Windows), `ogren` (videolardan dakika atıflı playbook), `insta-kayit` (kendi Instagram koleksiyonların, yalnız Claude in Chrome ile).
- Profiller artık hiçbir bağlayıcıyı kapatmaz. 1.30 kurduysan Figma, HeyGen, Google Drive, Higgsfield ve ElevenLabs girdileri `~/.claude/settings.json` → `deniedMcpServers` içinde kalır; istemiyorsan sil.
- Düzeltmeler: panelde kit sürümü yeniden görünür; `worker-opus` artık belirtiyi değil kök nedeni düzeltmeyi söyler; Codex modelleri sabit ad yerine serinin son sürümü.
- Opus/Sonnet 5.6 move: rules written for older models that held the new ones back are relaxed. Reading is free, changes stay in scope; on small ambiguity pick the sensible option, continue and say so; `medium` effort is a start, not a ceiling; quota pressure never lowers code quality.
- max100: auto-compact, Bash output and workflow size follow Claude Code defaults. `null` in a profile removes the key from live settings. Needs Claude Code 2.1.354 or later.
- New skills: `armada-izle` (video watching tool, Windows), `ogren` (playbooks from videos with timestamped citations), `insta-kayit` (your own saved Instagram collections, only through Claude in Chrome).
- Profiles no longer block any connector. If you installed 1.30, the Figma, HeyGen, Google Drive, Higgsfield and ElevenLabs entries stay in `~/.claude/settings.json` → `deniedMcpServers`; delete them if you do not want them.
- Fixes: the panel shows the kit version again; `worker-opus` now asks for the root cause instead of a symptom patch; Codex models follow the latest of each series instead of fixed names.

## 1.30
- İlk açık sürüm. Kurulum, profiller, global kurallar, tempo statusline'ı, işçi alt ajanlar, proje hafızası (`hafiza`), skill'ler ve modlar (`armada`, `cache-tax`, `reflect`, `savvy`, `donanim`, `ponytail-fold`, `llm-council`; isteğe bağlı `kovan`, `armada-tema`; kapalı `blast-radius`).
- First public release. Installer, plan profiles, global rules, tempo status line, worker subagents, project memory (`hafiza`), skills and mods (`armada`, `cache-tax`, `reflect`, `savvy`, `donanim`, `ponytail-fold`, `llm-council`; optional `kovan`, `armada-tema`; off by default `blast-radius`).
