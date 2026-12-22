# insta.ps1 öz-testi: pwsh insta.test.ps1  (geçici dizinde çalışır, gerçek dizine dokunmaz)
$ErrorActionPreference = 'Stop'
$betik = Join-Path $PSScriptRoot 'insta.ps1'
$env:INSTA_DIZIN = Join-Path ([IO.Path]::GetTempPath()) "insta-test-$PID"
$girdi = Join-Path $env:INSTA_DIZIN 'girdi.txt'
New-Item -ItemType Directory -Force $env:INSTA_DIZIN | Out-Null
function Assert($kosul, $mesaj) { if (-not $kosul) { throw "BAŞARISIZ: $mesaj" } }
function Set-Sayfa([string[]]$kodlar) {
  $s = foreach ($k in $kodlar) { "  link [ref_1] href=`"/yazar/reel/$k/`""; "   image `"aciklama \`"$k\`"`" [ref_2]" }
  Set-Content $girdi $s -Encoding utf8
}
try {
  Set-Sayfa 'B', 'A'
  $c = & $betik ekle -Koleksiyon t -Girdi $girdi
  Assert ($c -contains 'DURUM: taban') 'ilk tarama taban'
  Set-Sayfa 'B', 'A'
  $c = & $betik ekle -Koleksiyon t -Girdi $girdi
  Assert ($c -contains 'yeni yok') 'ikinci tarama yeni yok'
  Set-Sayfa 'D', 'C', 'B', 'A'
  $c = & $betik ekle -Koleksiyon t -Girdi $girdi -Kuru
  Assert ($c -contains 'YENI: 2 (kuru, yazılmadı)') 'kuru yazmaz'
  $c = & $betik ekle -Koleksiyon t -Girdi $girdi
  Assert ($c -contains 'DURUM: bilinene-ulasildi' -and $c -contains 'YENI: 2') 'iki yeni'
  $c = & $betik liste -Koleksiyon t
  Assert ($c[0] -eq '## t: son 7 günde 2 yeni (toplam 4)') "liste sayımı: $($c[0])"
  Assert ($c -match 'aciklama "D"') 'açıklama tırnağı çözülür'
  'TAMAM'
} finally { Remove-Item -Recurse -Force $env:INSTA_DIZIN; Remove-Item Env:INSTA_DIZIN }
