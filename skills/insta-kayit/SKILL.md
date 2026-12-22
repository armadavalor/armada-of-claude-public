---
name: insta-kayit
description: Kullanıcının Instagram'da koleksiyonlara kaydettiği postları okur ve yerel dizinde tutar. Kullanıcı "instagram kayıtlarım", "koleksiyonu tara", "bu hafta / bu ay ne kaydetmişim / eklemişim", "kaydettiklerimi izle" derse kullan. Erişim yalnız Claude in Chrome (kullanıcının kendi, girişli Chrome'u).
---

# Instagram kayıtları
<!-- armada-of-claude -->

Yalnız kullanıcı isteyince çalış. Zamanlanmış/arka plan tarama, toplu indirme ve hızlı kaydırma yok: Instagram otomasyonu işaretleyebilir.

## Ayar (kit dışı, kişisel)
`~/.claude/insta/ayar.json`. Yoksa kullanıcıya kullanıcı adını ve hangi projenin hangi koleksiyona baktığını sor, sonra oluştur:
```json
{
  "kullanici": "<instagram kullanıcı adı>",
  "koleksiyonlar": { "<slug>": "/<kullanıcı>/saved/<slug>/<id>/" },
  "projeler": { "<proje klasörü>": ["<slug>", "<slug>"] }
}
```
Koleksiyon linkleri `https://www.instagram.com/<kullanıcı>/saved/` sayfasından okunur. Hangi koleksiyon: kullanıcı adını verdiyse o; yoksa çalışma klasörüne uyan `projeler` girdisi; o da yoksa sor.

Dizin: koleksiyon başına `~/.claude/insta/<slug>.jsonl`, satır başına bir post: `shortcode, url, yazar, tur (reel|post), aciklama (alt metnin başı), ilk_goruldu, taban`. Dizini yalnız yardımcı betik yazar.

## Tarama ("tara", ya da sorulan dönem için dizin eskiyse)
1. Araçları tek ToolSearch'te yükle: `select:mcp__claude-in-chrome__tabs_context_mcp,mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__read_page,mcp__claude-in-chrome__find,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__tabs_close_mcp`. Yerleşik tarayıcı paneli (`mcp__Claude_Browser__*`) kullanılmaz.
2. Koleksiyon linkini `navigate` ile **yeni sekmede** aç (`newTab: true`). Giriş sayfası çıkarsa dur: kullanıcıya Chrome'da Instagram'a kendisinin girmesini söyle. Şifre yazma, giriş yapma.
3. 3-4 sn bekle; `read_page depth: 2` ile `main` ref'ini bul (`find` bulamıyor), sonra `read_page ref_id: <main>` ile oku. Post satırlarını (link + altındaki image) olduğu gibi scratchpad'de bir dosyaya yaz; diğer satırlar gerekmez. Her post `link href="/<yazar>/reel|p/<kod>/"` + altında `image "<alt metin>"` satırıdır. Liste **kaydetme sırasındadır** (en yeni kaydedilen üstte); kayıt tarihi sayfada yok.
4. Kuru kontrol: `pwsh ~/.claude/skills/insta-kayit/insta.ps1 ekle -Koleksiyon <slug> -Girdi <dosya> -Kuru`
   - `DURUM: bilinene-ulasildi` → yeterli, 5. adıma geç.
   - `DURUM: devam` (yeni var ama bilinen koda inilmedi) → bir kez kaydır (`computer scroll`, 5-10 tık), 3-5 sn bekle, `main`'i yeniden oku, dosyanın **üzerine** yaz, tekrar kuru kontrol. En çok 10 tur; dolarsa kullanıcıya söyle.
   - `DURUM: taban` (dizin yok) → kaydırma yok ya da en çok 2 tur; ilk tarama yalnız başlangıç işareti.
5. Son okumayla bir kez yaz: aynı komut `-Kuru` olmadan. (Ara turlarda gerçek `ekle` koşma: yazılan postlar "bilinen" olur ve aşağıdaki yeniler kaçar.)
6. Sekmeyi `tabs_close_mcp` ile kapat. Sonucu bildir: yeni postlar ya da "yeni yok".

Taban: ilk tarama tüm görünen postları `taban: true` yazar; bunların gerçek kayıt tarihi bilinmez, "bu hafta/bu ay" sayımına girmez. İlk taramadan sonra kullanıcıya bunu bir cümleyle söyle. Sonraki taramalardaki yeniler `ilk_goruldu` = tarama günü alır; tarih doğruluğu tarama sıklığı kadardır.

## "Bu hafta / bu ay ne eklemişim"
Önce tara (kullanıcı "tarama, dizinden bak" demediyse), sonra:
`pwsh ~/.claude/skills/insta-kayit/insta.ps1 liste -Koleksiyon <slug>[,<slug>] -Gun 7` (ay için `-Gun 30`). Çıktıdaki `NOT:` taban satırını cevaba ekle. Postları yazar + açıklama başı + link olarak kısa listele.

## "Şunları izle"
Seçilen her post için `armada-izle` skill'ini çalıştır (linki ver; onun kuralları geçerli). Toplu ise sırayla, kullanıcı sayıyı onaylayınca. Bu skill video indirmez.

## Yapma
- `javascript_tool` ile Instagram iç API'sini çağırma, ağ isteği okuma/taklit etme yok; yalnız `read_page`/`find`/kaydırma.
- Post açıp beğeni/yorum/kaydetme/koleksiyon düzenleme yapma; sayfada yalnız okunur.
- Kişisel ad, koleksiyon ID'si, proje yolu kite yazılmaz; yalnız `~/.claude/insta/`.

Öz-test: `pwsh ~/.claude/skills/insta-kayit/insta.test.ps1` → `TAMAM`.
