---
name: temizlik
description: Proje hijyeni ve arşivleme. Eski/dağınık dosyaları, karışan tasarımları, durumsuz kararları bulur; kullanıcı seçtikten sonra _arsiv/ altına tek tek taşır ve kaydeder. Tetik: "/temizlik", "projeyi temizle", "eski dosyalar karıştı", "arşivle", "yön değişti", "pivot", "spagetti oldu".
---

# /temizlik

Amaç: aktif çalışma alanında **yalnız geçerli olan** kalsın; eskisi silinmez, `_arsiv/` altında nedeniyle durur.
Sıfır-token tarama önce, model düşüncesi sonra. Kullanıcı seçmeden hiçbir şey taşınmaz.

## 1. Tara (token yakmaz)
```
pwsh ~/.claude/hafiza/hafiza.ps1 kontrol <repo>
```
`docs/` hafızası yoksa önce sor: `pwsh ~/.claude/hafiza/hafiza.ps1 kur <repo> -Yon "<tek cümle yön>"` (var olan dosyaya dokunmaz).

## 2. Öner (tek tablo, dosya okumadan)
Rapordaki her UYARI için bir satır: `# | ne | öneri | risk`. Öneri türleri:
- **arşivle**: `git mv <yol> _arsiv/YYYY-MM-kisa-ad/` + `NEDEN.md` (2-4 satır: ne, neden bırakıldı, yerine ne geçti, tarih).
- **etiketle**: dokümana `<!-- durum: aktif -->` ya da `<!-- durum: arşiv -->` (arşivse taşı).
- **kanonikleştir**: aynı varlığın kopyaları varsa (logo, renk, şema, prompt) geçerli olanı `docs/KANONIK.md`'ye yaz, diğerlerini arşivle.
- **karar düzelt**: durumsuz karar satırına AKTİF/GEÇERSİZ; çakışanı GEÇERSİZ yap, `Yerine` sütununa yeni no.
- **gitignore**: araç artıkları (`.playwright-mcp/`, `_scratch/` …) — taşıma yok, sadece ignore.
- **büyük ikili**: `git tag arsiv/YYYY-MM-ad` + sil (geri dönüş: `git checkout <tag> -- <yol>`). Bu her zaman ayrı onay.
- **istisna**: adı arşiv/kopya gibi görünen ama canlı kullanılan yol (yedek betiği, yayımlı `-final` varlık): taşıma/yeniden adlandırma yerine KANONIK `## İstisna` listesine `- \`yol\` | neden`. Yalnız eski/yayımlı varlık için; yeni dosyaya düzgün ad.
Belirsiz olanı (aktif mi arşiv mi bilmiyorum) "soru" olarak işaretle; tahminle taşıma.

## 3. Kullanıcı seçer
AskUserQuestion ya da "şu numaralar" — seçilmeyen dokunulmaz. Silme önerme; arşiv = taşıma.

## 4. Uygula (her öğe = bir commit, kullanıcı commit istediyse)
1. `git mv` (git dışıysa normal taşıma) → `NEDEN.md`.
2. Koddaki referansları güncelle ya da kaldır; `_arsiv/` yoluna **referans bırakma**.
3. `docs/KARARLAR.md`'ye satır: `| K-NNN | tarih | AKTİF | <ne arşivlendi, neden> | <geçersiz kılınan no> | /temizlik |`.
4. `docs/KANONIK.md` güncelle (yeni geçerli yol).
5. Mesaj: `chore: arşivle <kisa-ad> (<neden>)`.

## 5. Doğrula
`hafiza.ps1 kontrol` tekrar → uyarı sayısı düştü mü; typecheck/test varsa çalıştır (arşive referans kaldıysa kırılır). Sonucu tek satırla bildir: `önce N uyarı → şimdi M`.
Pre-commit kapısı (`.githooks/pre-commit` → `kontrol -Kapi`) koddan `_arsiv/` referansını, kopya/geçici adlı dosyayı ve Durum'suz karar satırını commit'te durdurur. Kapı durdurduysa `--no-verify` önerme; sebebi düzelt.

## Yön değişikliği (pivot) protokolü
Kullanıcı "artık X yapıyoruz" dediğinde:
1. KARARLAR'a yeni AKTİF satır; eski yönü GEÇERSİZ yap.
2. Eski yöne ait klasör/dokümanları **toplu** öner (tek `_arsiv/YYYY-MM-eski-yon/`).
3. Arşivlemeden **önce** `git tag pivot/YYYY-MM-ad` öner (ayrı onay). Tag eski yönün tam fotoğrafıdır: `git checkout pivot/... -- <yol>` ile geri gelir.
4. JS/TS projesiyse taşımadan sonra `npx knip --no-progress | tail -40`: eski yönden kalan ölü export/dosya/bağımlılık listesi. Tek tek öner, toplu silme yok.
5. DEVIR'in "Yön" bölümünü yeniden yaz (`/devir`).

## Dondurma protokolü
Proje ya da alt sistem bir süre beklemeye alınacaksa ("şimdilik bırakıyoruz"):
1. `/devir`: "Şu an" + "Yarım kalan" eksiksiz; geri dönünce ilk komut "Sıradaki adım"ın 1. maddesi olsun.
2. KARARLAR'a `| K-NNN | tarih | AKTİF | <ad> donduruldu: <neden>, dönüş koşulu <ne olursa> | - | /temizlik |`.
3. Donan dokümanın başına `<!-- durum: arşiv -->` değil `<!-- durum: aktif -->` + ilk satıra `> Donduruldu YYYY-MM-DD: <neden>`. Dondurma ≠ arşiv; geçerli ama bekliyor.
4. Süreli bir şey varsa (ödeme, sertifika, form tarihi) KANONIK `## Süreli` listesine yaz; `kontrol` 30 gün kala uyarır.
Çözme: KARARLAR'da dondurma satırını GEÇERSİZ yap, yeni satır "devam".

## Tatbikat (3 ayda bir; KANONIK `## Süreli`de tarihi var)
Arşivin işe yaradığını kanıtla, yoksa arşiv yalnız çöp kutusudur:
1. `_arsiv/` altından bir varlık seç (kullanıcıya sor); `git mv` ile geçici olarak yerine getir ya da `git checkout pivot/<tag> -- <yol>`.
2. Kod/test hâlâ derleniyor mu, NEDEN.md hâlâ anlaşılır mı bak (NEDEN.md'yi okumak serbest; arşivlenmiş içerik değil).
3. Geri al (`git restore --staged --worktree <yol>` ya da tersine `git mv`); commit yok.
4. KANONIK'teki tatbikat tarihini +3 ay yap; sonucu DERSLER'e tek satır yaz (sorun çıktıysa).

## Yapma
- `_arsiv/` içini okuma, oradan kopyalama, oradaki tasarımı örnek alma (kullanıcı açıkça o dosyayı istemedikçe).
- Eski migration, yayımlanmış API sözleşmesi, `CHANGELOG` gibi tarih kayıtlarını arşivleme ya da düzenleme; bunlar zaten tarihtir. Şema değişikliği = yeni migration.
- Lisansı/kaynağı belirsiz varlığı kanonikleştirme; önce `docs/LISANSLAR.md`'ye satır.
- Onaysız silme, onaysız tag, onaysız commit. `.env*` dosyalarını açma.
