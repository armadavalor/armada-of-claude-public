<#
  insta-kayit yardımcısı: Instagram koleksiyon dizinini (~/.claude/insta/<slug>.jsonl) tutar.
  Tarayıcıya dokunmaz; ajanın kaydettiği read_page çıktısını ayrıştırır.

  pwsh insta.ps1 ekle  -Koleksiyon <slug> -Girdi <read_page.txt> [-Kuru]
  pwsh insta.ps1 liste -Koleksiyon <slug>[,<slug>] [-Gun 7]
  Dizin yeri: $env:INSTA_DIZIN (test için) yoksa ~/.claude/insta
#>
param(
  [Parameter(Mandatory, Position = 0)][ValidateSet('ekle', 'liste')][string]$Komut,
  [Parameter(Mandatory)][string[]]$Koleksiyon,
  [string]$Girdi,
  [int]$Gun = 7,
  [switch]$Kuru
)
$ErrorActionPreference = 'Stop'
$dizin = if ($env:INSTA_DIZIN) { $env:INSTA_DIZIN } else { Join-Path $HOME '.claude/insta' }

function Read-Dizin([string]$slug) {
  $yol = Join-Path $dizin "$slug.jsonl"
  if (-not (Test-Path $yol)) { return @() }
  @(Get-Content $yol -Encoding utf8 | Where-Object { $_.Trim() } | ForEach-Object { $_ | ConvertFrom-Json })
}

# read_page satırları: link [ref_N] href="/<yazar>/(reel|p)/<kod>/"  ardından  image "<alt>" [ref_M]
function Get-Postlar([string[]]$satirlar) {
  $postlar = [System.Collections.Generic.List[object]]::new()
  $gorulen = @{}
  for ($i = 0; $i -lt $satirlar.Count; $i++) {
    if ($satirlar[$i] -notmatch 'href="/([^/"]+)/(reel|p)/([^/"]+)/"') { continue }
    $yazar, $tur, $kod = $Matches[1], $Matches[2], $Matches[3]
    if ($gorulen.ContainsKey($kod)) { continue }
    $gorulen[$kod] = $true
    $alt = ''
    if ($i + 1 -lt $satirlar.Count -and $satirlar[$i + 1] -match '^\s*image "(.*)" \[ref_\d+\]\s*$') {
      $alt = $Matches[1] -replace '\\"', '"'
    }
    $postlar.Add([ordered]@{
        shortcode = $kod
        url       = "https://www.instagram.com/$yazar/$tur/$kod/"
        yazar     = $yazar
        tur       = $(if ($tur -eq 'reel') { 'reel' } else { 'post' })
        aciklama  = $alt
      })
  }
  , $postlar
}

if ($Komut -eq 'ekle') {
  if ($Koleksiyon.Count -ne 1) { throw 'ekle tek koleksiyon alır.' }
  if (-not $Girdi -or -not (Test-Path $Girdi)) { throw "Girdi dosyası yok: $Girdi" }
  $slug = $Koleksiyon[0]
  $eski = Read-Dizin $slug
  $taban = $eski.Count -eq 0
  $bilinen = @{}
  foreach ($k in $eski) { $bilinen[$k.shortcode] = $true }

  $postlar = Get-Postlar (Get-Content $Girdi -Encoding utf8)
  if ($postlar.Count -eq 0) { throw 'Girdide post linki yok (read_page çıktısı mı? oturum açık mı?).' }

  # Liste kaydetme sırasında (en yeni üstte): ilk bilinen koda kadar olanlar yeni.
  $yeni = [System.Collections.Generic.List[object]]::new()
  $ulasti = $false
  foreach ($p in $postlar) {
    if ($bilinen.ContainsKey($p.shortcode)) { $ulasti = $true; break }
    $yeni.Add($p)
  }
  $bugun = (Get-Date).ToString('yyyy-MM-dd')
  if (-not $Kuru -and $yeni.Count) {
    New-Item -ItemType Directory -Force $dizin | Out-Null
    $satirlar = foreach ($p in $yeni) {
      $p.ilk_goruldu = $bugun
      $p.taban = $taban
      $p | ConvertTo-Json -Compress
    }
    Add-Content -Path (Join-Path $dizin "$slug.jsonl") -Value $satirlar -Encoding utf8
  }
  $durum = if ($taban) { 'taban' } elseif ($ulasti) { 'bilinene-ulasildi' } else { 'devam' }
  "DURUM: $durum"
  "YENI: $($yeni.Count)$(if ($Kuru) { ' (kuru, yazılmadı)' })"
  foreach ($p in $yeni) { "- [$($p.tur)] @$($p.yazar) $($p.url) | $($p.aciklama)" }
  if (-not $taban -and $yeni.Count -eq 0) { 'yeni yok' }
  return
}

# liste
$sinir = (Get-Date).Date.AddDays(-$Gun).ToString('yyyy-MM-dd')
foreach ($slug in $Koleksiyon) {
  $kayit = Read-Dizin $slug
  if ($kayit.Count -eq 0) { "## ${slug}: dizin yok, önce tara."; continue }
  $tabanlar = @($kayit | Where-Object taban)
  $tabanTarih = ($tabanlar | Select-Object -First 1).ilk_goruldu
  $son = @($kayit | Where-Object { -not $_.taban -and $_.ilk_goruldu -ge $sinir })
  "## ${slug}: son $Gun günde $($son.Count) yeni (toplam $($kayit.Count))"
  if ($tabanlar.Count) { "NOT: $tabanTarih taramasındaki $($tabanlar.Count) post taban; kayıt tarihi bilinmediği için sayılmaz." }
  foreach ($p in $son) { "- $($p.ilk_goruldu) [$($p.tur)] @$($p.yazar) $($p.url) | $($p.aciklama)" }
}
