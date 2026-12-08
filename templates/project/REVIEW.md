# Review kırmızı çizgileri
<!-- /code-review bu dosyayı okur (kök ve üst klasör REVIEW.md). 5-10 satır; projeye özgü olanı yaz, genel iyi pratiği değil. -->
- Para/ödeme ve kimlik kodu: her değişiklikte test + insan onayı; tutar hesabı yuvarlama hatasına bak.
- Commit'lenmiş migration düzenlenmez; veri silen migration geri alma adımı olmadan geçmez.
- Sır (anahtar, token) koda ve loga girmez; kullanıcıya hata ayrıntısı sızmaz.
- Dış girdi (istek, dosya, webhook) sınırda doğrulanır.
- Görsel değişiklik: KANONIK referansıyla karşılaştırılmış ekran görüntüsü olmadan bitti sayılmaz.
- <projeye özel: dokunulmaz dosya / API sözleşmesi / performans bütçesi>
