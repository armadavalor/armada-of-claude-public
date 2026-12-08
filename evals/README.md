# Kit evals

`claude plugin eval` paketleri `mods/<mod>/evals/<vaka>/{prompt.md,graders/*.md}` altındadır (mod başına 3 vaka). cache-tax, reflect, savvy arayüz modlarıdır (band/pane, davranışı değiştirmez); vakaları "girişim yok" regresyon testidir. blast-radius gerçek davranış değiştirir (yıkıcı komutu durdurur): `with-without` farkı yalnız orada anlamlıdır.

```bash
cd mods/blast-radius && claude plugin eval . --trust-plugin --ablation with-without --max-cost-usd 1 --no-publish
```

Önkoşul: `claude` CLI'sinin giriş yapmış olması (`claude /login`); eval çocuğu masaüstü oturumunu devralmıyor ("Not logged in"). Modlar masaüstü mod motoruna (`claude-code` modülü) bağlıdır; headless çocukta yüklenip yüklenmediği KOŞULMADI, doğrulanmadı.
