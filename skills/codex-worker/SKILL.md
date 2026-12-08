---
name: codex-worker
description: Mekanik işleri, testleri, dokümanı ve bağımsız review'ı ChatGPT Pro'daki Codex CLI'ye devret. Claude kotasını korur. Her projede geçerli; proje sınırları repo kökündeki AGENTS.md'de.
---

# codex-worker

Codex = ucuz işçi, ayrı kota (ChatGPT Pro). Claude = orkestratör, reviewer. Codex repo kökündeki `AGENTS.md`'yi otomatik okur. AGENTS.md yoksa önce kit şablonundan oluştur (kit klonunda `templates/AGENTS.md`; klonun yolu `~/.claude/armada-kit.json` → `kitPath`) ve "Dokunma" listesini projeye göre doldur.

## Codex'e giden işler
- Mekanik: sabit yeniden adlandırma, import düzeni, lint/typecheck hatası temizliği, dosya taşıma.
- Test yazımı: spec açık, mevcut kalıp var.
- i18n / string taşıma (anlam değiştirmeden).
- Dokümantasyon, README, spec taslağı.
- İkinci görüş: bir bug'a bağımsız teşhis; Claude'un çözümüne alternatif.
- Bağımsız review: `codex exec review --uncommitted`.

## Claude'da kalan işler
AGENTS.md "Dokunma" listesi + genel kural: çekirdek motor/state, auth, para/puan, şema ve migration, çok dosyalı mimari değişiklik, "neden bozuldu bilmiyorum" avı.

## Çağrı kalıbı
Her görev kısa, tek konulu spec. Çıktı dosyaya, ana bağlama yalnız o dosyanın özeti. `$REPO` = repo kökü, `$TMP` = scratchpad.

```bash
# 1) Normal iş, çalışma ağacında (Claude aynı anda aynı dosyalara dokunmaz)
codex exec -s workspace-write -C "$REPO" -o "$TMP/codex-out.md" \
  "GÖREV: <tek cümle>. KAPSAM: <dosya/klasör>. KABUL: <test/komut>. AGENTS.md kurallarına uy."

# 2) Riskli/deneysel iş, izole worktree (Claude paralel çalışırken)
codex exec --worktree -s workspace-write -C "$REPO" -o "$TMP/codex-out.md" "<spec>"

# 3) Bağımsız review
codex exec review --uncommitted -C "$REPO" -o "$TMP/codex-review.md"

# 4) İkinci görüş, dosyaya dokunmadan
codex exec -s read-only -C "$REPO" -o "$TMP/codex-opinion.md" \
  "Soru: <bug/karar>. Kod değiştirme, teşhis ve önerini yaz."
```

Model/effort (güncel 2026-11-27, kaynak: `codex` 0.172 model listesi): varsayılan `gpt-6.1-terra` (~/.codex/config.toml; hızlı, görsel/computer-use güçlü) + `-c model_reasoning_effort="medium"`. Zor kod işinde `-m gpt-6.2-sol`. `gpt-6-sol`, `gpt-6-luna` ve tüm `gpt-5.6-*` legacy: kullanma. Yeni model çıkınca `~/.codex/models_cache.json` ile kontrol et. Model "not in accessible catalog" diye reddedilirse CLI eskidir: `npm i -g @openai/codex@latest`. Zor teşhiste `"high"`. Uzun sürebilir: Bash `timeout` 600000, gerekirse `run_in_background`.

## Claude'un dönüş kontrolü (her seferinde)
1. `$TMP/codex-out.md` oku (kısa).
2. `git diff --stat`; AGENTS.md "Dokunma" listesine giren dosya varsa diff'i geri al, işi kendin yap.
3. Projenin typecheck/lint/test komutunu kendin çalıştır; Codex'in "geçti" beyanına güvenme.
4. Proje yasaklarını grep'le (AGENTS.md "Zorunlu" bölümü).
5. Kabul: kullanıcıya rapor. Ret: tek düzeltme turu, hâlâ kötüyse Claude'a al ve nedenini söyle.

## Sınırlar
- Codex'e canlı sunucu, deploy, DB migration uygulama, git push verilmez.
- Aynı dosyada Claude ve Codex aynı anda çalışmaz; paralel iş = `--worktree`.
- Codex çıktısı ana bağlama ham yapıştırılmaz; özet.

## Büyük işte güç birliği (KARAR 2026-09-12, kullanıcı)
ChatGPT Pro'da **GPT 6.2 Astra** (`gpt-6.2-astra`) açık. Büyük/mimari işlerde orkestratör + Astra birlikte:
1. Orkestratör spec'i yazar.
2. Astra'ya read-only ikinci plan: `codex exec -s read-only -m gpt-6.2-astra -c model_reasoning_effort="high" -o "$TMP/astra-plan.md" "Spec: ... Kendi planını, riskleri ve farkları yaz. Kod değiştirme."`
3. Orkestratör iki planı karşılaştırır, sentezi kullanıcıya sunar; uygulama model tablosuna göre (Opus/Sonnet, mekanik kısmı Codex).
4. Bitişte bağımsız review: `codex exec review --uncommitted -m gpt-6.2-astra`.
Astra pahalı; ayak işine değil, büyük işe.

## Tempo bağı
Statusline `7d` used > tempo ise implementasyon payını Codex'e kaydır; FREN durumunda Claude yalnız spec + review yapar.

## Agent Board (kullanıcı takibi)
Her devirde: `node ~/.claude/agent-board/board.mjs add "<başlık>" --agent codex --model <m> --project <p>` (id döner); bitince `set <id> --status review|done|failed --note "..."`. Görünüm: `~/.claude/agent-board/board.html`.
