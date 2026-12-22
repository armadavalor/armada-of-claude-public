# Run every mod's unit tests (claude plugin test, README "Mods") + runner tests, and check that the
# shared bar.ts copies are identical. Exit 1 on any failure. Called by install.ps1 -Check -Test.
$ErrorActionPreference = 'Stop'
$Kit = Split-Path $PSScriptRoot -Parent
$Mods = Join-Path $Kit 'mods'
$failed = @()

# bar.ts is copied into each mod (mods load in isolation); a drifted copy renders a different bar
$BarCopies = @('armada', 'cache-tax', 'ponytail-fold') | ForEach-Object { Join-Path $Mods "$_/hooks/bar.ts" }
$hashes = @($BarCopies | ForEach-Object { if (Test-Path -LiteralPath $_) { (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash } else { "missing:$_" } })
if (@($hashes | Select-Object -Unique).Count -ne 1) {
    for ($i = 0; $i -lt $BarCopies.Count; $i++) { Write-Host "bar.ts $($hashes[$i].Substring(0, [Math]::Min(12, $hashes[$i].Length)))  $($BarCopies[$i])" }
    $failed += 'bar.ts copies differ'
} else { Write-Host 'bar.ts: 3 copies identical' }

if (-not (Get-Command claude -ErrorAction SilentlyContinue)) { Write-Host 'FAIL: claude is not on PATH (claude plugin test is required)'; exit 1 }
$ErrorActionPreference = 'Continue'  # test output goes to stderr too
foreach ($dir in (Get-ChildItem -LiteralPath $Mods -Directory)) {
    # --strict: type errors in a hooks module or its tests are warnings otherwise, and a mod with them still loads
    $out = claude plugin validate --strict $dir.FullName 2>&1
    if ($LASTEXITCODE -ne 0) {
        $out | Where-Object { "$_" -match 'error|line \d+' } | Select-Object -First 5 | ForEach-Object { Write-Host "$($dir.Name)/validate: $_" }
        $failed += "$($dir.Name)/validate"
    }
    if (@(Get-ChildItem -LiteralPath $dir.FullName -Recurse -File -Filter '*.test.ts*' -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '\.test\.tsx?$' -and $_.FullName -notmatch '[\\/]node_modules[\\/]' }).Count -gt 0) {
        $out = claude plugin test $dir.FullName 2>&1
        $code = $LASTEXITCODE
        $out | Select-Object -Last 2 | ForEach-Object { Write-Host "$($dir.Name): $_" }
        if ($code -ne 0) { $failed += $dir.Name }
    }
    # runner/ is plain node (no claude-code/testing); run its tests with node --test when there are any
    $runnerTests = @(Get-ChildItem -LiteralPath (Join-Path $dir.FullName 'runner') -File -Filter '*.test.*' -ErrorAction SilentlyContinue)
    if ($runnerTests.Count -gt 0) {
        $out = node --test @($runnerTests | ForEach-Object { $_.FullName }) 2>&1
        $code = $LASTEXITCODE
        $out | Select-Object -Last 3 | ForEach-Object { Write-Host "$($dir.Name)/runner: $_" }
        if ($code -ne 0) { $failed += "$($dir.Name)/runner" }
    }
}

$out = pwsh -NoProfile -File (Join-Path $PSScriptRoot 'project-memory.test.ps1') 2>&1
$code = $LASTEXITCODE
$out | Select-Object -Last 5 | ForEach-Object { Write-Host "project-memory: $_" }
if ($code -ne 0) { $failed += 'project-memory' }

# Panel reads `install.ps1 -Check -Json` via Windows PowerShell (OEM console code page): the line must be ASCII or ↔/≤ turn into control chars and JSON.parse fails
$ps = if ($env:OS -eq 'Windows_NT') { 'powershell' } else { 'pwsh' }
$jsonLine = @(& $ps -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $Kit 'install.ps1') -Check -Json 2>$null | Where-Object { "$_".StartsWith('{') }) | Select-Object -Last 1
$jsonOk = $jsonLine -and $jsonLine -cmatch '^[\x20-\x7E]+$'
if ($jsonOk) { try { $null = $jsonLine | ConvertFrom-Json } catch { $jsonOk = $false } }
Write-Host "check-json: $(if ($jsonOk) { 'ascii + valid' } else { 'BROKEN' })"
if (-not $jsonOk) { $failed += 'check-json' }

# Public export leak gate: private kit only (the script and its test are not exported)
$gateTest = Join-Path $PSScriptRoot 'public-export.test.ps1'
if (Test-Path -LiteralPath $gateTest) {
    $out = pwsh -NoProfile -File $gateTest 2>&1
    $code = $LASTEXITCODE
    $out | Select-Object -Last 5 | ForEach-Object { Write-Host "public-export: $_" }
    if ($code -ne 0) { $failed += 'public-export' }
}

if ($failed.Count -gt 0) { Write-Host "test-all: FAIL ($($failed -join ', '))"; exit 1 }
Write-Host 'test-all: OK'
exit 0
