---
name: agy-worker
description: Mekanik iş, test/doküman, uzun-bağlam okuma ve bağımsız ikinci görüşü Antigravity CLI'ye (agy, Google hesabı kotası) devret. YALNIZ kullanıcı "agy / antigravity / gemini kullan" deyince. Claude kotasını korur.
---

# agy-worker

Antigravity CLI (`agy`) = Gemini CLI'nin halefi (eski `gemini` Google girişi 2026-06-18'de kapandı; `@google/gemini-cli` girişi çalışmaz, kullanma). Ayrı kota (kullanıcının Google hesabı). Claude = orkestratör + reviewer. **Yalnız kullanıcı açıkça isteyince** çağrılır (Codex ile aynı kural); aksi halde işçi = Claude ajanları.

## Kurulum / durum (doğrulandı 2026-10-08)
- Binary: `$LOCALAPPDATA/agy/bin/agy.exe` (PATH'te DEĞİL; Bash'te `AGY="$LOCALAPPDATA/agy/bin/agy.exe"`). Sürüm 1.3.1; önce `agy` ile oturum açılmış olmalı.
- Modelleri listele: `"$AGY" models` (hesap/kota değişebilir, şüphede yeniden çalıştır).
- Headless (`-p`) Windows'ta Bash'ten ve yönlendirilmiş çıktıyla ÇALIŞTI (8 sn, `OK`/dosya yazma testi). Bilinen eski hang hatası bu sürümde görülmedi; yine de HER ZAMAN `timeout` + `--print-timeout` + `< /dev/null` kullan.

## Modeller (agy models, 2026-10-08)
| Slug | Ne zaman |
|---|---|
| `gemini-3.8-flash-low/medium/high` | **Varsayılan işçi.** Mekanik dönüşüm, test yazımı, doküman, format. `low` = hızlı/ucuz, zor değilse `medium`. |
| `gemini-3.7-flash-*`, `gemini-3.6-flash-*` | Eski flash; 3.8 hata verirse yedek. |
| `gemini-3.1-pro-high` / `-low` | Zor akıl yürütme: bağımsız teşhis, ikinci görüş, geniş repo okuma/özetleme. En pahalı Gemini. |
| `claude-sonnet-4-6`, `claude-opus-4-6-thinking` | Kullanma: aynı model ailesini başka kotadan çağırmak anlamsız, ana kotamızda zaten daha yenisi var. |
| `gpt-oss-120b-medium` | Kullanma (kalite belirsiz); yalnız kullanıcı isterse. |

Not: Gemini'nin güçlü yanı çok uzun bağlam + hızlı flash. Motor/state/auth/para/sözlük/yarış koşulu işi VERİLMEZ (CLAUDE.md "ucuz modele asla").

## Gidecek işler
- Mekanik: toplu yeniden adlandırma, import düzeni, lint temizliği, dosya taşıma.
- Test yazımı (spec açık, kalıp var), dokümantasyon, README/spec taslağı.
- Geniş okuma: "bu klasörde X nerede kullanılıyor, özetle" (read-only).
- Bağımsız ikinci görüş / review (read-only, aşağıda).

## Çağrı kalıpları
`$REPO` repo kökü, `$TMP` scratchpad. Prompt tek konulu, aptalca spesifik: GÖREV + KAPSAM (dosya yolları) + KABUL (komut) + DOKUNMA. agy repo `CLAUDE.md`/`AGENTS.md`'yi okur mu doğrulanmadı: kuralları prompta yaz.

```bash
AGY="$LOCALAPPDATA/agy/bin/agy.exe"

# 1) Düzenleme işi (dosya yazar)
cd "$REPO" && timeout 600 "$AGY" -p "GÖREV: ... KAPSAM: ... KABUL: ... DOKUNMA: ..." \
  --mode accept-edits --model gemini-3.8-flash-medium --print-timeout 540s \
  < /dev/null > "$TMP/agy-out.md" 2> "$TMP/agy-err.txt"

# 2) Salt okuma: ikinci görüş / review / geniş keşif (plan modu, dosya yazmaz)
cd "$REPO" && timeout 600 "$AGY" -p "Soru: ... Kod değiştirme; teşhis ve öneriyi yaz." \
  --mode plan --model gemini-3.1-pro-high --print-timeout 540s \
  < /dev/null > "$TMP/agy-opinion.md" 2> "$TMP/agy-err.txt"

# 3) Bağımsız review (agy'de review alt komutu yok): diff'i prompta ver
git -C "$REPO" diff > "$TMP/d.patch"; "$AGY" -p "Şu diff'i bug/regresyon için review et: $(cat "$TMP/d.patch")" --mode plan ...
```
- Yapılandırılmış çıktı gerekirse: `--output-format json` veya `--json-schema <şema|yol>`.
- Ek klasör: `--add-dir`. Sohbete devam: `-c`. Terminal kısıtı: `--sandbox`.
- Headless'ta shell komutu isteyen iş `permissions.allow` kuralıyla da (`command(...)`) geçmedi (2026-10-08 denendi). Kullanıcı 2026-10-08'de izin verdi: komut gereken işte `--dangerously-skip-permissions` EKLE (çalışır); yalnız dosya düzenleme/okuma için gerekmez. Prompta kapsam + DOKUNMA'yı yaz, dönüşte `git diff --stat` ile denetle.
- PowerShell'den çağırırsan Start-Process'te prompt'u iç tırnakla ver (`'"metin"'`), yoksa "unexpected argument" hatası.
- Uzun iş: Bash `run_in_background`.

## Claude'un dönüş kontrolü (her seferinde, codex-worker ile aynı)
1. Çıktı dosyasını oku (kısa); `agy-err.txt` boş mu bak.
2. `git diff --stat`; kapsam dışı / "Dokunma" dosyasına giren değişikliği geri al.
3. Projenin typecheck + lint + ilgili testi KENDİN çalıştır; agy'nin "bitti" beyanına güvenme.
4. Proje yasaklarını grep'le (locale'siz `toUpperCase`, emoji, `index.css` vb.).
5. Kabul → kullanıcıya rapor. Ret → tek düzeltme turu, olmazsa Claude alır, nedenini söyle.

## Sınırlar
- Canlı sunucu, deploy, DB migration, `git push`, sır dosyaları agy'ye verilmez.
- Aynı dosyada Claude ve agy aynı anda çalışmaz; paralel = ayrı worktree.
- Çıktı ana bağlama ham yapıştırılmaz; özet.
- Kota/limit hatası ya da model yok hatasında `agy models` yeniden çalıştır, bir kademe değiştir.

## Agent Board (kullanıcı takibi)
Her devirde: `node ~/.claude/agent-board/board.mjs add "<başlık>" --agent agy --model <m> --project <p>` (id döner); bitince `set <id> --status review|done|failed --note "..."`. Görünüm: `~/.claude/agent-board/board.html`.
