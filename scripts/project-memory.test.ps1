# project-memory.ps1 check: CLAUDE.md checks (Test-ClaudeMd, Test-Commands). Runs in a temporary git repo; exit 1 = failure.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$MemoryScript = Join-Path (Split-Path $PSScriptRoot -Parent) 'project-memory/project-memory.ps1'
$fail = @()

function Invoke-Case([string]$name, [string]$claudeMd, [string[]]$want, [string[]]$notWant) {
  $repo = Join-Path ([IO.Path]::GetTempPath()) "memory-test-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
  New-Item -ItemType Directory -Path $repo | Out-Null
  try {
    git -C $repo init -q 2>$null
    if ($claudeMd) { Set-Content -LiteralPath (Join-Path $repo 'CLAUDE.md') -Value $claudeMd -Encoding utf8 }
    $out = (pwsh -NoProfile -File $MemoryScript check $repo 2>&1) -join "`n"
    foreach ($w in $want) { if ($out -notmatch [regex]::Escape($w)) { $script:fail += "${name}: '$w' missing" } }
    foreach ($w in $notWant) { if ($out -match [regex]::Escape($w)) { $script:fail += "${name}: '$w' should not appear" } }
  } finally { Remove-Item -LiteralPath $repo -Recurse -Force }
}

$good = "# P`n`n## Commands`n- verify: ``pwsh tools/verify.ps1```n`n## Don't`n- x"
Invoke-Case 'missing' '' @('No CLAUDE.md') @()
Invoke-Case 'good' $good @('Summary: ') @('No CLAUDE.md', 'lines (limit', 'Commands')
Invoke-Case 'long' ($good + ("`n- line" * 70)) @('lines (limit 60)') @()
Invoke-Case 'no-commands' "# P`n`n## Don't`n- x" @("no '## Commands' section") @()
Invoke-Case 'no-test' "# P`n`n## Commands`n- dev: ``npm run dev```n`n## Test note`n- the test is not here" @('no verify/test/build line') @()

if ($fail.Count -gt 0) { $fail | ForEach-Object { Write-Host "FAIL $_" }; exit 1 }
Write-Host 'project-memory.test: 5 cases OK'
exit 0
