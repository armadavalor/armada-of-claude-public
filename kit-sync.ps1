# Armada kit sync helpers (dot-sourced by install.ps1): hash, drift check, pull, sync. PowerShell 5.1+ and 7+.
# Expects $Kit, $ClaudeDir, $DryRun in the caller scope.
$StateName = 'armada-kit.json'
$ReviewDays = 30

function Get-NormHash([string] $path) {
    $bytes = [System.IO.File]::ReadAllBytes($path)
    if ([Array]::IndexOf($bytes, [byte]0) -lt 0) {
        $text = [System.Text.Encoding]::UTF8.GetString($bytes) -replace "`r`n", "`n"
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($text)
    }
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '').ToLower() } finally { $sha.Dispose() }
}

function Read-Manifest { Get-Content -LiteralPath (Join-Path $Kit 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json }

function Read-KitState {
    $p = Join-Path $ClaudeDir $StateName
    $h = @{}
    if (-not (Test-Path -LiteralPath $p)) { return $h }
    $o = Get-Content -LiteralPath $p -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($o.files) { foreach ($f in $o.files.PSObject.Properties) { $h[$f.Name] = [string]$f.Value } }
    return $h
}

function Read-KitStateVersion {
    $p = Join-Path $ClaudeDir $StateName
    if (-not (Test-Path -LiteralPath $p)) { return '' }
    return [string](Get-Content -LiteralPath $p -Raw -Encoding UTF8 | ConvertFrom-Json).version
}

# Profile of the last full install, so a re-run without -Profile (hub "Update kit") keeps pro20.
function Read-KitStateProfile {
    $p = Join-Path $ClaudeDir $StateName
    if (-not (Test-Path -LiteralPath $p)) { return '' }
    return [string](Get-Content -LiteralPath $p -Raw -Encoding UTF8 | ConvertFrom-Json).profile
}

# kitPath of the last install, so a moved kit's old mods\ entries can be dropped from PLUGIN_DIRS.
function Read-KitStatePath {
    $p = Join-Path $ClaudeDir $StateName
    if (-not (Test-Path -LiteralPath $p)) { return '' }
    return [string](Get-Content -LiteralPath $p -Raw -Encoding UTF8 | ConvertFrom-Json).kitPath
}

# Live -> kit with LF line endings for text, so the kit repo stays LF.
function Copy-ToKit([string] $src, [string] $dst) {
    $dir = Split-Path $dst -Parent
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    $bytes = [System.IO.File]::ReadAllBytes($src)
    if ([Array]::IndexOf($bytes, [byte]0) -lt 0) {
        $text = [System.Text.Encoding]::UTF8.GetString($bytes) -replace "`r`n", "`n"
        [System.IO.File]::WriteAllText($dst, $text, (New-Object System.Text.UTF8Encoding($false)))
    } else { [System.IO.File]::WriteAllBytes($dst, $bytes) }
}

function Write-KitState($hashes, $version, $profileName = (Read-KitStateProfile)) {
    $files = [ordered]@{}
    foreach ($k in ($hashes.Keys | Sort-Object)) { $files[$k] = $hashes[$k] }
    $obj = [ordered]@{ kitPath = $Kit; version = $version; profile = $profileName; installedAt = (Get-Date).ToString('s'); files = $files }
    $json = $obj | ConvertTo-Json -Depth 5
    [System.IO.File]::WriteAllText((Join-Path $ClaudeDir $StateName), $json, (New-Object System.Text.UTF8Encoding($false)))
}

function Get-RelFiles([string] $root) {
    if (-not (Test-Path -LiteralPath $root)) { return @() }
    $len = $root.TrimEnd('\', '/').Length
    @(Get-ChildItem -LiteralPath $root -Recurse -File -Force | ForEach-Object { $_.FullName.Substring($len + 1).Replace('\', '/') })
}

function Test-Reparse([string] $path) { ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0 }

# Every managed pair: @{ dst; kit; live; keep; skill }. Dirs list the union of kit and live files.
function Get-Managed($manifest) {
    $out = New-Object System.Collections.ArrayList
    foreach ($f in $manifest.files) {
        $keep = $null; if ($f.PSObject.Properties['keepSwitch']) { $keep = $f.keepSwitch }
        [void]$out.Add(@{ dst = $f.dst; kit = (Join-Path $Kit $f.src); live = (Join-Path $ClaudeDir $f.dst); keep = $keep; skill = $null })
    }
    foreach ($d in $manifest.dirs) {
        $kitRoot = Join-Path $Kit $d.src; $liveRoot = Join-Path $ClaudeDir $d.dst
        $isSkills = ($d.dst -eq 'skills')
        $rels = @{}
        foreach ($r in (Get-RelFiles $kitRoot)) { $rels[$r] = $true }
        if ($isSkills) {
            # live side: only skill folders the kit already has; the rest is "unregistered" (handled by Get-Unregistered)
            foreach ($r in (Get-RelFiles $liveRoot)) { if (Test-Path -LiteralPath (Join-Path $kitRoot ($r.Split('/')[0]))) { $rels[$r] = $true } }
        } else {
            foreach ($r in (Get-RelFiles $liveRoot)) { $rels[$r] = $true }
        }
        foreach ($r in ($rels.Keys | Sort-Object)) {
            $skill = $null; if ($isSkills) { $skill = $r.Split('/')[0] }
            [void]$out.Add(@{ dst = "$($d.dst)/$r"; kit = (Join-Path $kitRoot $r); live = (Join-Path $liveRoot $r); keep = $null; skill = $skill })
        }
    }
    return $out
}

function Get-Status($m, $state) {
    $hasKit = Test-Path -LiteralPath $m.kit; $hasLive = Test-Path -LiteralPath $m.live
    if (-not $hasKit -and -not $hasLive) { return 'absent' }
    if (-not $hasLive) { return 'missing-live' }
    # hash in state but file gone from kit = deleted in kit on purpose; never copy it back
    if (-not $hasKit) { if ($state.ContainsKey($m.dst)) { return 'deleted-in-kit' }; return 'missing-kit' }
    $hk = Get-NormHash $m.kit; $hl = Get-NormHash $m.live
    if ($hk -eq $hl) { return 'same' }
    if (-not $state.ContainsKey($m.dst)) { return 'different' }
    $hs = $state[$m.dst]
    if ($hl -eq $hs) { return 'kit-newer' }
    if ($hk -eq $hs) { return 'live-newer' }
    return 'conflict'
}

function Get-Unregistered($manifest) {
    $liveSkills = Join-Path $ClaudeDir 'skills'; $kitSkills = Join-Path $Kit 'skills'
    if (-not (Test-Path -LiteralPath $liveSkills)) { return @() }
    $ext = @($manifest.external | ForEach-Object { $_.name }) + @($manifest.ignore)
    @(Get-ChildItem -LiteralPath $liveSkills -Force | Where-Object {
        ($ext -notcontains $_.Name) -and -not (Test-Path -LiteralPath (Join-Path $kitSkills $_.Name))
    } | ForEach-Object { $_.Name })
}

function Get-BrokenRefs($manifest) {
    $md = Join-Path $Kit 'CLAUDE.global.md'
    if (-not (Test-Path -LiteralPath $md)) { return @() }
    $ext = @($manifest.external | ForEach-Object { $_.name })
    $names = [regex]::Matches((Get-Content -LiteralPath $md -Raw -Encoding UTF8), 'skills/([A-Za-z0-9_-]+)') | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique
    @($names | Where-Object { ($ext -notcontains $_) -and -not (Test-Path -LiteralPath (Join-Path $Kit "skills/$_")) })
}

function Get-StaleReviews {
    $p = Join-Path $Kit 'REVIEW.md'
    if (-not (Test-Path -LiteralPath $p)) { return @() }
    $out = @()
    foreach ($line in (Get-Content -LiteralPath $p -Encoding UTF8)) {
        if ($line -notmatch '^\|') { continue }
        $cells = @($line.Trim().Trim('|').Split('|') | ForEach-Object { $_.Trim() })
        $last = $cells[$cells.Count - 1]
        if ($last -notmatch '^\d{4}-\d{2}-\d{2}$') { continue }
        $age = ((Get-Date).Date - [datetime]::ParseExact($last, 'yyyy-MM-dd', $null)).Days
        if ($age -gt $ReviewDays) { $out += ,@{ path = $cells[0]; status = 'review-due'; age = $age } }
    }
    return $out
}

# Latest git tag vs manifest.version; '' when they match or git/tags are missing.
function Get-TagMismatch($manifest) {
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) { return '' }
    $tag = git -C $Kit describe --tags --abbrev=0 2>$null
    if (-not $tag) { return '' }
    $want = "v$($manifest.version)"
    if ($tag -eq $want) { return '' }
    return "latest tag $tag, manifest $want"
}

# One-line JSON for the panel, \uXXXX for non-ASCII: Windows PowerShell writes stdout in the OEM code page, where ↔/≤ become control chars
function ConvertTo-AsciiJson($obj) {
    [regex]::Replace(($obj | ConvertTo-Json -Depth 5 -Compress), '[^\x20-\x7E]', { param($m) '\u{0:x4}' -f [int][char]$m.Value })
}

function Invoke-KitCheck($manifest, [bool] $AsJson) {
    $state = Read-KitState
    $items = @(); $files = 0
    foreach ($m in (Get-Managed $manifest)) {
        $s = Get-Status $m $state
        if ($s -eq 'absent') { continue }
        $files++
        if ($s -ne 'same') { $items += ,@{ path = $m.dst; status = $s } }
    }
    foreach ($n in (Get-Unregistered $manifest)) { $items += ,@{ path = "skills/$n"; status = 'unregistered' } }
    foreach ($n in (Get-BrokenRefs $manifest)) { $items += ,@{ path = "skills/$n"; status = 'broken-link' } }
    $reviews = @(Get-StaleReviews)
    $drift = @($items).Count
    if ($AsJson) {
        $all = @(); foreach ($i in ($items + $reviews)) { $all += ,[ordered]@{ path = $i.path; status = $i.status } }
        $o = [ordered]@{ version = [string]$manifest.version; drift = $drift; review = $reviews.Count; tag = (Get-TagMismatch $manifest); items = $all }
        Write-Output (ConvertTo-AsciiJson $o)
        return
    }
    foreach ($i in ($items + $reviews)) { Write-Host ('{0,-14} {1}' -f $i.status, $i.path) }
    $tagWarn = Get-TagMismatch $manifest
    if ($tagWarn) { Write-Host "WARN version: $tagWarn" }
    Write-Host "kit $($manifest.version): $files files, drift=$drift, review=$($reviews.Count)"
}

function Invoke-KitPull($manifest, [string[]] $Include) {
    $state = Read-KitState
    $unreg = @(Get-Unregistered $manifest)
    $pulled = 0; $conflicts = @()
    foreach ($m in (Get-Managed $manifest)) {
        $s = Get-Status $m $state
        $inc = $m.skill -and ($Include -contains $m.skill)
        $take = ($s -eq 'live-newer') -or ($s -eq 'missing-kit') -or ($inc -and $s -eq 'different')
        if ($s -eq 'conflict') { $conflicts += $m.dst; continue }
        if ($s -eq 'deleted-in-kit') { Write-Host "deleted-in-kit (not pulled): $($m.dst)"; continue }
        if (-not $take) { continue }
        if ($DryRun) { Write-Host "pull $($m.dst) [$s]"; $pulled++; continue }
        Copy-ToKit $m.live $m.kit
        $state[$m.dst] = Get-NormHash $m.kit
        Write-Host "pulled $($m.dst) [$s]"; $pulled++
    }
    # unregistered skills: only the ones named in -Include
    foreach ($n in $unreg) {
        if ($Include -notcontains $n) { continue }
        $src = Join-Path (Join-Path $ClaudeDir 'skills') $n
        if (Test-Reparse $src) { Write-Host "SKIP skills/$n : symlink (external)"; continue }
        foreach ($r in (Get-RelFiles $src)) {
            $dst = Join-Path (Join-Path $Kit 'skills') "$n/$r"
            if ($DryRun) { Write-Host "pull skills/$n/$r [unregistered]"; $pulled++; continue }
            Copy-ToKit (Join-Path $src $r) $dst
            $state["skills/$n/$r"] = Get-NormHash $dst
            Write-Host "pulled skills/$n/$r [unregistered]"; $pulled++
        }
    }
    foreach ($c in $conflicts) { Write-Host "conflict (merge by hand): $c" }
    if (-not $DryRun -and $pulled -gt 0) { Write-KitState $state ([string]$manifest.version) }
    Write-Host "pull: $pulled files, conflict=$($conflicts.Count)"
    if (-not $DryRun) {
        if (Get-Command git -ErrorAction SilentlyContinue) { git -C $Kit status --short }
        Write-Host 'The kit changed: review it, then commit + push.'
    }
}

# Panel "Sync" button: copy only the one-sided changes, both ways. Conflicts and
# unregistered skills stay for a person. Keeps the installed version in the state,
# so a newer kit still reads as "update with install.ps1".
function Invoke-KitSync($manifest) {
    $state = Read-KitState
    $toLive = 0; $toKit = 0; $left = 0
    foreach ($m in (Get-Managed $manifest)) {
        $s = Get-Status $m $state
        if ($s -eq 'absent' -or $s -eq 'same') { continue }
        # Invoke-KitSync output is JSON for the panel: no Write-Host here, it lands in "left"
        if ($s -eq 'deleted-in-kit') { $left++; continue }
        if ($s -eq 'kit-newer' -or $s -eq 'missing-live') {
            if (-not $DryRun) {
                $dir = Split-Path $m.live -Parent
                if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
                Copy-Item -LiteralPath $m.kit -Destination $m.live -Force
                $state[$m.dst] = Get-NormHash $m.kit
            }
            $toLive++; continue
        }
        if ($s -eq 'live-newer' -or $s -eq 'missing-kit') {
            if (-not $DryRun) { Copy-ToKit $m.live $m.kit; $state[$m.dst] = Get-NormHash $m.kit }
            $toKit++; continue
        }
        $left++
    }
    if (-not $DryRun -and ($toLive + $toKit) -gt 0) {
        $installed = Read-KitStateVersion
        Write-KitState $state ($(if ($installed) { $installed } else { [string]$manifest.version }))
    }
    Write-Output (ConvertTo-AsciiJson ([ordered]@{ toLive = $toLive; toKit = $toKit; left = $left; dryRun = [bool]$DryRun }))
}
