# insta.ps1 self-test: pwsh insta.test.ps1  (runs in a temp folder, does not touch the real index)
$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot 'insta.ps1'
$env:INSTA_DIR = Join-Path ([IO.Path]::GetTempPath()) "insta-test-$PID"
$page = Join-Path $env:INSTA_DIR 'input.txt'
New-Item -ItemType Directory -Force $env:INSTA_DIR | Out-Null
function Assert($condition, $message) { if (-not $condition) { throw "FAILED: $message" } }
function Set-Page([string[]]$codes) {
  $s = foreach ($k in $codes) { "  link [ref_1] href=`"/author/reel/$k/`""; "   image `"caption \`"$k\`"`" [ref_2]" }
  Set-Content $page $s -Encoding utf8
}
try {
  Set-Page 'B', 'A'
  $c = & $script add -Collection t -InputFile $page
  Assert ($c -contains 'STATUS: baseline') 'first scan is the baseline'
  Set-Page 'B', 'A'
  $c = & $script add -Collection t -InputFile $page
  Assert ($c -contains 'nothing new') 'second scan finds nothing new'
  Set-Page 'D', 'C', 'B', 'A'
  $c = & $script add -Collection t -InputFile $page -DryRun
  Assert ($c -contains 'NEW: 2 (dry run, not written)') 'dry run does not write'
  $c = & $script add -Collection t -InputFile $page
  Assert ($c -contains 'STATUS: reached-known' -and $c -contains 'NEW: 2') 'two new'
  $c = & $script list -Collection t
  Assert ($c[0] -eq '## t: 2 new in the last 7 days (4 total)') "list count: $($c[0])"
  Assert ($c -match 'caption "D"') 'quotes in the caption are unescaped'
  'OK'
} finally { Remove-Item -Recurse -Force $env:INSTA_DIR; Remove-Item Env:INSTA_DIR }
