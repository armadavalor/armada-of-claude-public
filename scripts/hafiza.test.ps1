# hafiza.ps1 kontrol: CLAUDE.md denetimleri (Test-ClaudeMd, Test-Commands). Geçici git deposunda koşar; exit 1 = hata.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$Hafiza = Join-Path (Split-Path $PSScriptRoot -Parent) 'hafiza/hafiza.ps1'
$fail = @()

function Invoke-Case([string]$name, [string]$claudeMd, [string[]]$want, [string[]]$notWant) {
  $repo = Join-Path ([IO.Path]::GetTempPath()) "hafiza-test-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
  New-Item -ItemType Directory -Path $repo | Out-Null
  try {
    git -C $repo init -q 2>$null
    if ($claudeMd) { Set-Content -LiteralPath (Join-Path $repo 'CLAUDE.md') -Value $claudeMd -Encoding utf8 }
    $out = (pwsh -NoProfile -File $Hafiza kontrol $repo 2>&1) -join "`n"
    foreach ($w in $want) { if ($out -notmatch [regex]::Escape($w)) { $script:fail += "${name}: '$w' yok" } }
    foreach ($w in $notWant) { if ($out -match [regex]::Escape($w)) { $script:fail += "${name}: '$w' olmamalı" } }
  } finally { Remove-Item -LiteralPath $repo -Recurse -Force }
}

$good = "# P`n`n## Komutlar`n- verify: ``pwsh tools/verify.ps1```n`n## YAPMA`n- x"
Invoke-Case 'yok' '' @('CLAUDE.md yok') @()
Invoke-Case 'iyi' $good @() @('CLAUDE.md yok', 'satır (sınır', 'Komutlar')
Invoke-Case 'uzun' ($good + ("`n- satır" * 70)) @('satır (sınır 60)') @()
Invoke-Case 'komutsuz' "# P`n`n## YAPMA`n- x" @("'## Komutlar' bölümü yok") @()
Invoke-Case 'testsiz' "# P`n`n## Komutlar`n- dev: ``npm run dev```n`n## Test notu`n- test burada değil" @('verify/test/build satırı yok') @()

if ($fail.Count -gt 0) { $fail | ForEach-Object { Write-Host "FAIL $_" }; exit 1 }
Write-Host 'hafiza.test: 5 durum OK'
exit 0
