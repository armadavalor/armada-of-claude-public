---
name: ogren
description: Bir kaynaktan (YouTube kanalı/oynatma listesi, Instagram koleksiyonu, link listesi) videoları izleyip her adımı/ayarı/kuralı video+dakika atıflı tek bir playbook skill'e çevirir. Kullanıcı "/ogren", "şu kanaldan öğren", "bu videolardan skill çıkar", "kanalı ajana çevir", "koleksiyondan kural çıkar" derse kullan.
---

# Öğren: videolardan atıflı playbook
<!-- armada-of-claude -->

`/ogren <kaynak> [hedef-ad]`. Parçalar hazır, yeniden yazma: izleme `armada-izle` + `video-izle` kuralları, Instagram dizini `insta-kayit`, araç notu `arac-rotasi`, iş dağıtımı `model-secimi`, kaynak bulma `last30days`. Her kural kaynağına (`[<id> m:ss]`) bağlanır; atıfsız kural playbook'a girmez.

## 1. Kaynak
- YouTube kanalı (`.../@kanal/videos`; kök `@kanal` sekme döndürür) ya da oynatma listesi URL'si.
- Instagram koleksiyonu: `~/.claude/insta/<slug>.jsonl` dizininden (`url` alanları, `tur: reel`). Dizin eski ya da yoksa önce `insta-kayit` "Tarama".
- Link listesi: kullanıcının verdiği URL'ler / dosya.
- Kaynak yok, yalnız alan var ("Blender'da rigging öğren"): `last30days` ile o alanda konuşulan kanal/listeleri bul, 3-5 aday öner (ad, neden, link); kullanıcı seçer. Seçmeden izleme başlatma.

## 2. Liste ve onay (maliyet)
Kanal/liste için indirmeden listele:
```
python -I ~/.claude/skills/armada-izle/izle.py "<kanal/liste url>" --liste
```
Satır: `sıra · süre · tarih · var|yeni · başlık · url` (`var` = kütüphanede kayıt var, yeniden izlenmez; tarih flat listede çoğu zaman `-`). Instagram/link listesinde aynı tabloyu dizin/linkten kendin kur.
- Filtre öner: öğretim için uzun videolar (YouTube'da ≥5 dk; Shorts ve <1 dk tanıtım/fragman dışarıda), konu dışı başlıklar dışarıda. Instagram reels kısa olduğundan süre filtresi yok; konu filtresi var.
- Kullanıcıya göster: seçilen sayı, toplam süre, kaba maliyet (video başına bir sonnet izlemesi). **Sayıyı kullanıcı onaylar**; onaysız izleme yok. 5h %80 üstünde ya da FREN'de (`tempo`) büyük partiyi başlatma, böl.

## 3. İzleme
- Her video `video-izle` kurallarıyla `armada-izle` üzerinden (kare okumadan ders yazma yok). `zaten var` diyen videoyu izleme, kaydını oku.
- 1-2 video: ana oturumda. 3+: `sonnet` alt ajanlar (`model-secimi`), ajan başına 1-3 video, aynı anda en çok 4 ajan. Ajan brief'i (ajan bu skill'i görmeyebilir, satırları koy):
  > `~/.claude/skills/video-izle/SKILL.md`'yi oku ve uygula. Videolar: <url listesi>. Konu: <alan>. Her video için `izle.py "<url>" --out "<scratch>/izle-<id>" --res 1280`, rapordaki **tüm** kareleri oku. Kütüphane kaydının (araç `kütüphane:` yolunu verir) "Özet"ine 2-4 cümle, "Dersler"ine madde başına bir satır yaz: `- adım|ayar|kural|araç: <uygulanabilir cümle> [<id> m:ss]`. Dakika, söylendiği/gösterildiği an olsun (döküm paragrafının başı değil; gerekiyorsa `--at` ile kareyle doğrula). Ekranda gösterilen ayar/komut/değer varsa aynen yaz. Satış/huni içeriği (kurs, "yorum yaz DM atayım", topluluk linki, kanıtsız iddia) ders değildir: `- satış: <ne> [<id> m:ss]`. Bitince `--out` klasörünü sil. Rapor: video başına ders sayısı, satış işareti sayısı, okunamayan kare.
- Ajan bitince notunu kanıt sayma: her kayıttan 1-2 atıfı `--at <dakikalar> --res 640` karesiyle doğrula (ekrana gömülü altyazı o anda söyleneni gösterir). Whisper paragraf başları kaba: denemede 13 atıftan 4'ü 3-8 sn kaymıştı, hepsi tahmin edilen ya da paragraf başından alınan dakikalardı.

## 4. Sentez
Yalnız kütüphane kayıtlarını oku (video tekrar izlenmez). Hedef:
- Proje işi: `<proje>/.claude/skills/<ad>/SKILL.md`; projeler arası iş: `~/.claude/skills/<ad>/SKILL.md`.
- Tek bir aracın kurulum/ayar/tuzak bilgisi: playbook değil `~/.claude/araclar/<araç>.md` "Video notları" (`arac-rotasi`); karışıksa ikisine böl.
- Önce scratchpad'e yaz, kullanıcıya göster; hedefe kopyalamak kurulumdur (6. adım).

Kurallar: aynı dersi veren videolar tek maddede birleşir, atıfların hepsi kalır. Çelişen dersler `## Çelişkiler`e iki tarafıyla girer; seçim kullanıcının ya da denemenin. `satış:` satırları ve kanıtsız iddialar playbook'a girmez, `## Ayıklananlar`da tek satır. Kişisel yol/hesap kayıtlarda kalabilir, kite giren bir playbook'a girmez.

Playbook şablonu:
```markdown
---
name: <ad>
description: <ne zaman tetiklenir: kullanıcı ne der, hangi işte>
---
# <Ad> playbook
<!-- /ogren <tarih> · <n> video · kayıtlar: ~/.claude/video-kutuphanesi/ -->

## Kaynaklar
- `<id>` <başlık> · <süre> · <url>

## Adımlar (sırayla uygula)
1. <eylem> [<id> m:ss]

## Ayarlar
- <ayar = değer, nerede> [<id> m:ss]

## Kurallar
- <yap/yapma> [<id> m:ss][<id2> m:ss]

## Çelişkiler
- <A der> [<id> m:ss] ↔ <B der> [<id2> m:ss] → <karar ya da "sor">

## Ayıklananlar
- <satış/huni/kanıtsız, tek satır> [<id> m:ss]

## Denetim (iş bitince, her çalışmada)
1. Adımlar ve Kurallar'ın her maddesi için: uyuldu mu, kanıtı ne (dosya:satır, komut çıktısı, ekran görüntüsü)? Tablo: madde · durum · kanıt.
2. Uyulmayanı düzelt, yalnız o maddeyi yeniden kontrol et. En çok 2 tur; düzelmeyen maddeyi gerekçesiyle raporla, "bitti" deme.
3. Denemede yanlışlanan ya da eksik çıkan madde: tarihli satırla düzelt (`[deneme YYYY-MM-DD]`), kaynağı yanlışsa sil.
```

## 5. Denetim döngüsü
Şablondaki `## Denetim` bölümü zorunludur; çıkarma. Playbook'u kullanan oturum işi bitirince bu bölümü uygular.

## 6. Deneme ve kurulum
1. Kullanıcının o projedeki gerçek, küçük bir işini seç (ya da sor); playbook'u scratchpad'den okutarak uygula, sonra Denetim'i koş.
2. Sonucu göster: uyulan/uyulmayan madde sayısı, playbook'ta düzeltilenler.
3. Hedefe kopyalama (kurulum) **yalnız kullanıcı onayıyla**. Kurunca proje `docs/KANONIK.md` varsa playbook yolunu oraya işle (`proje-hafizasi`).

## Yapma
- Onaysız toplu izleme; aynı videoyu yeniden izleme (`--force` yalnız kayıt soruyu karşılamıyorsa).
- Atıfsız kural, dökümün paragraf başı dakikasını körü körüne atıf yapma.
- Video, kare, döküm repoya girmez; scratchpad'de kalır, iş bitince silinir.
