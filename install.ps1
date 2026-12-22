# Armada of Claude installer: portable Claude Code improvement mode (settings, rules, statusline,
# project memory, armada dashboard mod). PowerShell 5.1+ and 7+; macOS needs pwsh 7 (README "macOS").
# Usage:  powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1 -Profile max100
#         pwsh ./install.ps1 -Profile max100   (macOS)
#         ... -Profile pro20            (Claude Pro $20 plan)
#         ... -DryRun                   (show actions only)
#         ... -KeepClaudeMd             (do not replace ~/.claude/CLAUDE.md)
#         ... -Force                    (overwrite live files even if newer than kit)
#         ... -SkipResearch             (skip research MCPs + CLI tools, see skills\research-router)
#         ... -Check [-Test]            (drift report; -Test also runs scripts\test-all.ps1)
#         ... -Rollback [-BackupDate 20261116]  (restore latest/matching kit-backup, drop kit mods from PLUGIN_DIRS)
[CmdletBinding()]
param(
    [ValidateSet('max100', 'pro20')] [string] $Profile = 'max100',
    [switch] $DryRun,
    [switch] $KeepClaudeMd,
    [switch] $Force,
    [switch] $SkipResearch,
    [switch] $Check,
    [switch] $Json,
    [switch] $Pull,
    [switch] $Sync,
    [switch] $Test,
    [switch] $Rollback,
    [string] $BackupDate = '',
    [string[]] $Include = @(),
    [string[]] $Mods = @(),
    [string[]] $Remove = @()
)
$ErrorActionPreference = 'Stop'
$Kit = $PSScriptRoot
# -File passes 'a,b' as one string; split it
$Include = @($Include | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
$Mods = @($Mods | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
$Remove = @($Remove | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
$ClaudeDir = if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { Join-Path $HOME '.claude' }
$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$Backup = Join-Path (Join-Path $ClaudeDir 'archive') "kit-backup-$Stamp"
$HkcuBackupName = 'hkcu-CLAUDE_CODE_PLUGIN_DIRS.txt'
$PluginDirsVar = 'CLAUDE_CODE_PLUGIN_DIRS'
# Registry user env is Windows-only; on macOS settings.json env alone carries PLUGIN_DIRS. 5.1 has no $IsWindows (it only runs on Windows).
$OnWindows = ($PSVersionTable.PSVersion.Major -lt 6) -or $IsWindows
$EnvKey = if ($OnWindows) { 'HKCU:\Environment' } else { '' }
# Claude Code splits CLAUDE_CODE_PLUGIN_DIRS on the platform's path-list separator (';' Windows, ':' macOS).
$ListSep = [string][IO.Path]::PathSeparator
$DirSep = [string][IO.Path]::DirectorySeparatorChar
. (Join-Path $Kit 'kit-sync.ps1')
$Manifest = Read-Manifest
if (-not $PSBoundParameters.ContainsKey('Profile')) {
    $savedProfile = Read-KitStateProfile
    if ($savedProfile -in 'max100', 'pro20') { $Profile = $savedProfile }
}
# Video tool (armada-watch) needs only Python + yt_dlp + imageio_ffmpeg modules; no PATH binaries.
# Only reports; installing is the user's call.
function Get-VideoDepsHint {
    $py = @('python', 'python3' | Where-Object { Get-Command $_ -CommandType Application -ErrorAction SilentlyContinue }) | Select-Object -First 1
    if (-not $py) {
        $cmd = if ($OnWindows) { 'winget install -e --id Python.Python.3.12' } else { 'brew install python' }
        return "video tool dependency missing: python. Ask the user before installing: $cmd"
    }
    $miss = @('yt_dlp', 'imageio_ffmpeg' | Where-Object { & $py -c "import $_" 2>$null; $LASTEXITCODE -ne 0 })
    if ($miss.Count -eq 0) { return '' }
    $pkgs = ($miss -replace '_', '-') -join ' '
    "video tool dependencies missing: $($miss -join ', '). Ask the user before installing: $py -m pip install $pkgs"
}

if ($Check) {
    Invoke-KitCheck $Manifest ([bool]$Json)
    $videoHint = Get-VideoDepsHint
    if ($videoHint) { Write-Warning $videoHint }
    # Minimum CC: README "Minimum Claude Code". Warns, does not fail.
    $ccLine = try { (& claude --version 2>$null | Select-Object -First 1) } catch { $null }
    if ($ccLine -match '(\d+\.\d+\.\d+)' -and [version]$Matches[1] -lt [version]'2.1.354') {
        Write-Warning "Claude Code $($Matches[1]) is too old; the kit needs at least 2.1.354: Opus/Sonnet 5.6, and auto mode after February 16, 2027 (claude update)."
    }
    if ($Test) { & (Join-Path (Join-Path $Kit 'scripts') 'test-all.ps1'); exit $LASTEXITCODE }
    exit 0
}
if ($Pull) { Invoke-KitPull $Manifest $Include; exit 0 }
if ($Sync) { Invoke-KitSync $Manifest; exit 0 }

function Say($m) { Write-Host "[armada] $m" }
$State = Read-KitState
$NewState = @{}
function Do-Copy($m) {
    $name = $m.dst
    $st = Get-Status $m $State
    if ($st -eq 'same') { $NewState[$name] = Get-NormHash $m.kit; return }
    if ($st -eq 'absent') { return }
    if ($st -eq 'missing-kit') { Say "SKIP ${name}: not in the kit (get it with -Pull)"; return }
    if ($st -eq 'deleted-in-kit') { Say "SKIP ${name}: deleted in the kit, the live file can be removed by hand"; $NewState[$name] = $State[$name]; return }
    $write = $Force -or ($st -eq 'kit-newer') -or ($st -eq 'missing-live')
    if (-not $write) {
        Say "SKIP ${name} [$st]: run -Pull first, or use -Force"
        if ($State.ContainsKey($name)) { $NewState[$name] = $State[$name] }
        return
    }
    if ($DryRun) { Say "copy $name [$st]"; return }
    $dir = Split-Path $m.live -Parent
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    Backup-If $m.live
    Copy-Item -LiteralPath $m.kit -Destination $m.live -Force
    $NewState[$name] = Get-NormHash $m.kit
    Say "copied $name"
}
function Backup-If($path) {
    if (Test-Path $path) {
        $rel = $path.Substring($ClaudeDir.Length).TrimStart('\', '/')
        $dst = Join-Path $Backup $rel
        if ($DryRun) { Say "backup $rel"; return }
        $dir = Split-Path $dst -Parent
        if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
        Copy-Item -LiteralPath $path -Destination $dst -Force
    }
}
function Remove-KitMods([string] $current) {
    $prefix = (Join-Path $Kit 'mods') + $DirSep
    @(($current -split [regex]::Escape($ListSep)) | ForEach-Object { $_.Trim() } | Where-Object { $_ -and -not $_.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) }) -join $ListSep
}

# Rollback: restore the latest (or -BackupDate prefix) kit-backup, then drop this kit's mods\ from PLUGIN_DIRS.
if ($Rollback) {
    $archive = Join-Path $ClaudeDir 'archive'
    $pick = @(Get-ChildItem -LiteralPath $archive -Directory -Filter "kit-backup-$BackupDate*" -ErrorAction SilentlyContinue | Sort-Object Name -Descending) | Select-Object -First 1
    if (-not $pick) { throw "no backup: $(Join-Path $archive "kit-backup-$BackupDate*")" }
    Say "rollback <- $($pick.FullName)  dryRun=$DryRun"
    foreach ($f in (Get-ChildItem -LiteralPath $pick.FullName -Recurse -File)) {
        $rel = $f.FullName.Substring($pick.FullName.Length + 1)
        if ($rel -eq $HkcuBackupName) { continue }
        $live = Join-Path $ClaudeDir $rel
        if ($DryRun) { Say "restore $rel"; continue }
        Backup-If $live  # current file goes to a fresh backup, so the rollback itself can be undone
        $dir = Split-Path $live -Parent
        if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
        Copy-Item -LiteralPath $f.FullName -Destination $live -Force
        Say "restored $rel"
    }
    $SettingsPath = Join-Path $ClaudeDir 'settings.json'
    if (Test-Path $SettingsPath) {
        $s = Get-Content -LiteralPath $SettingsPath -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($s.PSObject.Properties['env'] -and $s.env.PSObject.Properties[$PluginDirsVar]) {
            $v = Remove-KitMods $s.env.$PluginDirsVar
            if ($DryRun) { Say "settings env $PluginDirsVar = $v" }
            else {
                $s.env.$PluginDirsVar = $v
                [System.IO.File]::WriteAllText($SettingsPath, ($s | ConvertTo-Json -Depth 30), (New-Object System.Text.UTF8Encoding($false)))
                Say "settings env $PluginDirsVar cleaned"
            }
        }
    }
    if ($EnvKey -and (Test-Path $EnvKey)) {
        $u = (Get-ItemProperty -LiteralPath $EnvKey -Name $PluginDirsVar -ErrorAction SilentlyContinue).$PluginDirsVar
        $v = Remove-KitMods $u
        if ($v -eq $u) { Say "user env $PluginDirsVar has no kit mods" }
        elseif ($DryRun) { Say "user env $PluginDirsVar = $v" }
        else { Set-ItemProperty -LiteralPath $EnvKey -Name $PluginDirsVar -Value $v -Type String; Say "user env $PluginDirsVar cleaned" }
    }
    $old = Join-Path $pick.FullName $HkcuBackupName
    if (Test-Path $old) { Say "pre-install user env value: $old" }
    Say 'Restart Claude Code.'
    exit 0
}

Say "profile=$Profile  claudeDir=$ClaudeDir  dryRun=$DryRun"
if (-not (Test-Path $ClaudeDir)) { New-Item -ItemType Directory -Force -Path $ClaudeDir | Out-Null }

# 1) Backups
$SettingsPath = Join-Path $ClaudeDir 'settings.json'
$ClaudeMdPath = Join-Path $ClaudeDir 'CLAUDE.md'
$CorePath = Join-Path (Join-Path $ClaudeDir 'rules') 'core.md'
Backup-If $SettingsPath; Backup-If $ClaudeMdPath; Backup-If $CorePath
Say "backup dir: $Backup"

# 2) Files (manifest.json is the single source; dirs mirror recursively)
$StatusDst = Join-Path $ClaudeDir 'statusline-pace.ps1'
foreach ($m in (Get-Managed $Manifest)) {
    if ($m.keep -and (Get-Variable -Name $m.keep -ValueOnly)) { Say "$($m.dst) kept"; continue }
    Do-Copy $m
}
# pro20 rule add-on: a separate rules file (auto-loaded like rules/core.md), not appended to CLAUDE.md,
# so CLAUDE.md keeps the kit hash and -Check/-Pull/-Sync do not pull the add-on into CLAUDE.global.md.
$Pro20Src = Join-Path (Join-Path $Kit 'profiles') 'pro20.rules.md'
$Pro20Dst = Join-Path (Join-Path $ClaudeDir 'rules') 'pro20.md'
if ($Profile -eq 'pro20') {
    if ($DryRun) { Say 'copy rules/pro20.md [pro20]' }
    else {
        $dir = Split-Path $Pro20Dst -Parent
        if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
        Backup-If $Pro20Dst; Copy-Item -LiteralPath $Pro20Src -Destination $Pro20Dst -Force; Say 'copied rules/pro20.md'
    }
} elseif (Test-Path $Pro20Dst) {
    if ($DryRun) { Say "remove rules/pro20.md [$Profile]" }
    else { Backup-If $Pro20Dst; Remove-Item -LiteralPath $Pro20Dst -Force; Say "removed rules/pro20.md [$Profile]" }
}

# 3) settings.json merge (existing keys kept, profile keys overlaid)
$ProfileObj = Get-Content -LiteralPath (Join-Path (Join-Path $Kit 'profiles') "$Profile.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$Settings = if (Test-Path $SettingsPath) { Get-Content -LiteralPath $SettingsPath -Raw -Encoding UTF8 | ConvertFrom-Json } else { [pscustomobject]@{} }

$PluginKeys = @('extraKnownMarketplaces', 'enabledPlugins', 'pluginConfigs')
foreach ($p in $ProfileObj.PSObject.Properties) {
    if ($p.Name -eq '_comment') { continue }
    if ($p.Name -eq 'env') {
        if (-not $Settings.PSObject.Properties['env']) { $Settings | Add-Member -NotePropertyName env -NotePropertyValue ([pscustomobject]@{}) }
        foreach ($e in $p.Value.PSObject.Properties) {
            if ($null -eq $e.Value) { $Settings.env.PSObject.Properties.Remove($e.Name); continue }
            $Settings.env | Add-Member -NotePropertyName $e.Name -NotePropertyValue $e.Value -Force
        }
        continue
    }
    # null in a profile = drop the key, so Claude Code's own default applies (1.33)
    if ($null -eq $p.Value) { $Settings.PSObject.Properties.Remove($p.Name); continue }
    # Plugin keys (ponytail, 2026-11-03): add missing entries only, so the user's other plugins and later toggles survive
    if ($PluginKeys -contains $p.Name) {
        if (-not $Settings.PSObject.Properties[$p.Name]) { $Settings | Add-Member -NotePropertyName $p.Name -NotePropertyValue ([pscustomobject]@{}) }
        foreach ($e in $p.Value.PSObject.Properties) {
            if (-not $Settings.($p.Name).PSObject.Properties[$e.Name]) { $Settings.($p.Name) | Add-Member -NotePropertyName $e.Name -NotePropertyValue $e.Value }
        }
        continue
    }
    # Denylist (1.27): union, so servers the user denied by hand stay denied
    if ($p.Name -eq 'deniedMcpServers') {
        $cur = @(if ($Settings.PSObject.Properties[$p.Name]) { $Settings.($p.Name) })
        $seen = @($cur | ForEach-Object { $_ | ConvertTo-Json -Compress })
        $add = @($p.Value | Where-Object { $seen -notcontains ($_ | ConvertTo-Json -Compress) })
        $Settings | Add-Member -NotePropertyName $p.Name -NotePropertyValue @($cur + $add) -Force
        continue
    }
    $Settings | Add-Member -NotePropertyName $p.Name -NotePropertyValue $p.Value -Force
}
$StatusExe = if ($OnWindows) { 'powershell' } else { 'pwsh' }
$StatusCmd = "$StatusExe -NoProfile -ExecutionPolicy Bypass -File `"$StatusDst`""
$Settings | Add-Member -NotePropertyName statusLine -NotePropertyValue ([pscustomobject]@{ type = 'command'; command = $StatusCmd }) -Force

# Mods: manifest mods.always + -Mods, appended to CLAUDE_CODE_PLUGIN_DIRS (existing entries kept).
# mods.off are removed on every run unless named in -Mods (install only appended, so a dropped mod stayed live, 2026-10-19).
# mods.optional are neither added nor removed by default: -Mods turns one on, -Remove turns it off (hive, 2026-10-19).
$ModNames = @($Manifest.mods.always) + @($Mods) | Where-Object { $_ } | Select-Object -Unique
$ModDirs = @($ModNames | ForEach-Object { Join-Path (Join-Path $Kit 'mods') $_ })
$OffDirs = @(@($Manifest.mods.off) + @($Remove) | Where-Object { $_ -and ($Mods -notcontains $_) } | ForEach-Object { (Join-Path (Join-Path $Kit 'mods') $_).TrimEnd('\', '/') })
# Kit moved: drop the previous kitPath's mods\ entries (they point at a folder that no longer holds the kit).
$OldKit = Read-KitStatePath
$OldModsPrefix = if ($OldKit -and ($OldKit.TrimEnd('\', '/') -ine $Kit.TrimEnd('\', '/'))) { (Join-Path $OldKit 'mods') + $DirSep } else { '' }
function Join-PluginDirs([string] $current, [string[]] $add) {
    $dirs = @(($current -split [regex]::Escape($ListSep)) | ForEach-Object { $_.Trim() } | Where-Object {
        $_ -and ($OffDirs -inotcontains $_.TrimEnd('\', '/')) -and -not ($OldModsPrefix -and $_.StartsWith($OldModsPrefix, [StringComparison]::OrdinalIgnoreCase))
    })
    foreach ($d in $add) {
        $known = $dirs | Where-Object { $_.TrimEnd('\', '/') -ieq $d.TrimEnd('\', '/') }
        if (-not $known) { $dirs = @($dirs) + $d }
    }
    return $dirs -join $ListSep
}
if (-not $Settings.PSObject.Properties['env']) { $Settings | Add-Member -NotePropertyName env -NotePropertyValue ([pscustomobject]@{}) }
$Settings.env | Add-Member -NotePropertyName $PluginDirsVar -NotePropertyValue (Join-PluginDirs $Settings.env.$PluginDirsVar $ModDirs) -Force

$SettingsJson = $Settings | ConvertTo-Json -Depth 30
if ($DryRun) { Say "settings.json would become:"; Write-Host $SettingsJson }
else {
    [System.IO.File]::WriteAllText($SettingsPath, $SettingsJson, (New-Object System.Text.UTF8Encoding($false)))
    Say 'settings.json merged'
}

# User env too: the registry value, not GetEnvironmentVariable (that returned empty here and wiped it, 2026-10-14)
if ($EnvKey -and (Test-Path $EnvKey)) {
    $userDirs = (Get-ItemProperty -LiteralPath $EnvKey -Name $PluginDirsVar -ErrorAction SilentlyContinue).$PluginDirsVar
    $newUserDirs = Join-PluginDirs $userDirs $ModDirs
    if ($newUserDirs -eq $userDirs) { Say "user env $PluginDirsVar already has mods" }
    elseif ($DryRun) { Say "user env $PluginDirsVar = $newUserDirs" }
    else {
        if (-not (Test-Path $Backup)) { New-Item -ItemType Directory -Force -Path $Backup | Out-Null }
        [System.IO.File]::WriteAllText((Join-Path $Backup $HkcuBackupName), [string]$userDirs, (New-Object System.Text.UTF8Encoding($false)))
        Set-ItemProperty -LiteralPath $EnvKey -Name $PluginDirsVar -Value $newUserDirs -Type String
        Say "user env $PluginDirsVar updated"
    }
}

if (-not $DryRun) { Write-KitState $NewState ([string]$Manifest.version) $Profile; Say "state: $StateName" }

# 4) Research tools (free, no API key). Remote MCPs + uv CLI tools used by skills\research-router.
$ResearchMcps = [ordered]@{ context7 = 'https://mcp.context7.com/mcp'; deepwiki = 'https://mcp.deepwiki.com/mcp' }
$ResearchTools = @('markitdown[all]', 'whisper-ctranslate2')
function Install-Research {
    if (Get-Command claude -ErrorAction SilentlyContinue) {
        $existing = (claude mcp list 2>&1) -join "`n"
        foreach ($name in $ResearchMcps.Keys) {
            if ($existing -match "(?m)^$name\:") { Say "mcp $name already present"; continue }
            if ($DryRun) { Say "claude mcp add -s user -t http $name $($ResearchMcps[$name])"; continue }
            claude mcp add -s user -t http $name $ResearchMcps[$name] | Out-Null
            Say "mcp $name added"
        }
    } else { Say 'SKIP research MCPs: claude not on PATH' }
    if (-not (Get-Command uv -ErrorAction SilentlyContinue)) { Say 'SKIP research CLIs: uv not installed (winget install astral-sh.uv / brew install uv)'; return }
    # copy mode: hardlinks + Defender scanning left half-extracted packages on this machine (2026-10-14)
    $env:UV_LINK_MODE = 'copy'
    $ErrorActionPreference = 'Continue'  # uv writes progress to stderr
    foreach ($tool in $ResearchTools) {
        if ($DryRun) { Say "uv tool install $tool"; continue }
        uv tool install $tool 2>&1 | Select-Object -Last 1 | ForEach-Object { Say "$tool : $_" }
    }
}
# rea (reverse engineering CLI, skills\rea). CLI only; MCP is added per project on demand.
$ReaMinNode = [version]'24.22.1'
function Install-Rea {
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Say 'SKIP rea: node not installed (winget install OpenJS.NodeJS.LTS / brew install node)'; return }
    $nodeVer = [version]((node --version) -replace '^v', '')
    if ($nodeVer -lt $ReaMinNode) { Say "SKIP rea: node $nodeVer < $ReaMinNode (winget upgrade OpenJS.NodeJS.LTS / brew upgrade node)"; return }
    if (Get-Command rea -ErrorAction SilentlyContinue) { Say 'rea already present (update: rea update)'; return }
    if ($DryRun) { Say 'npm install -g rea-agents'; return }
    $ErrorActionPreference = 'Continue'  # npm writes warnings to stderr
    npm install -g rea-agents 2>&1 | Select-Object -Last 1 | ForEach-Object { Say "rea : $_" }
}
if ($SkipResearch) { Say 'research tools skipped' } else { Install-Research; Install-Rea }

# 5) Manual checklist
Say ''
Say 'MANUAL (once per machine):'
Say ' - Restart Claude Code; run /context and confirm system prefix is small; statusline shows 7d/tempo after first reply.'
Say ' - Desktop app: disable unused connectors/MCP servers (each adds tool schemas to every turn).'
Say ' - codex login  (ChatGPT Pro) if Codex worker will be used; copy templates\AGENTS.md into each repo root.'
Say ' - New project: copy templates\project-CLAUDE.md to repo CLAUDE.md, fill in commands and forbidden list; then: pwsh ~/.claude/project-memory/project-memory.ps1 init <repo> -Direction "<one-line direction>"'
Say ' - Project hygiene (zero tokens): pwsh ~/.claude/project-memory/project-memory.ps1 check <repo>   (fixes: /cleanup)'
Say ' - Armada dashboard: claude plugin configure armada@inline   projects = Name=Path,Name=Path  (e.g. MyApp=C:/dev/myapp); then restart'
Say ' - Research: run /mcp, confirm context7 + deepwiki connected. If markitdown fails with "cannot import Session": uv cache clean requests; uv tool install --reinstall "markitdown[all]"'
Say " - Rollback: install.ps1 -Rollback  (backup: $Backup)"
$videoHint = Get-VideoDepsHint
if ($videoHint) { Say " - $videoHint" }
