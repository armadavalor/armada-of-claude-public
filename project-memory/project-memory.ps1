#Requires -Version 7
<#
.SYNOPSIS
  Project memory and archive layout: setup + zero-token health check.
.EXAMPLE
  pwsh project-memory.ps1 init "C:\dev\my-game" -Direction "Digging + progression game"
  pwsh project-memory.ps1 check "C:\dev\my-game"
  pwsh project-memory.ps1 check "C:\dev\my-game" -Gate
.NOTES
  Armada of Claude memory layout.
  init     : docs/HANDOFF, DECISIONS, CANONICAL, LESSONS, LICENSES + _archive/README + .ignore
             + .githooks/pre-commit (wired through a bridge in the shared .git/hooks/pre-commit; core.hooksPath
             is left alone and existing hooks are kept) + .claude/settings.json (deny reading _archive, graphify
             tip hooks) + .gitignore (graphify-out/). If graphify is on PATH: hook install + first graph.
             Existing files are not touched.
  check    : only reads and reports; changes no file. Does not read .env files.
  -Gate    : pre-commit gate. Runs only the blocking rules, exit 1 on a violation.
#>
param(
  [Parameter(Mandatory, Position = 0)][ValidateSet('init', 'check')][string]$Command,
  [Parameter(Position = 1)][string]$Repo = (Get-Location).Path,
  [string]$Direction = '—',
  [switch]$Strict,
  [switch]$Gate
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$STALE_HANDOFF_DAYS = 7
$STALE_HANDOFF_COMMITS = 10
$EXPIRY_WARN_DAYS = 30
$BIG_FILE_BYTES = 10MB
$LIST_LIMIT = 8
$CLAUDE_MD_MAX_LINES = 60  # 2026-12-02 survey: a long CLAUDE.md eats context on every turn
$ARCHIVE_SEGMENT = '^(_?archives?|old|_old|legacy|backups?|deprecated|bak)$'
$TEMP_NAME = '(?i)(\bcopy\b|\(\d+\)|[-_. ](old|bak|tmp|temp|backup|scratch)([-_. ]|$)|[-_. ]final([-_. ]|$)|^(tmp|temp|scratch)[-_.])'
$FILE_EXT = '(?i)\.(md|mdx|ts|tsx|js|jsx|mjs|cjs|json|jsonc|ps1|sh|lua|luau|py|toml|ya?ml|txt|css|scss|html|svg|png|jpe?g|webp|sql|env|example)$'
$TOOL_LEFTOVERS = '.playwright-mcp', '.codex-draft', '.impeccable', '.taskmaster', '.obsidian', '_scratch', 'scratch', 'tmp', 'temp', '.tmp'
$ENV_BUILTINS = 'NODE_ENV', 'CI', 'DEV', 'PROD', 'MODE', 'BASE_URL', 'SSR', 'PORT', 'HOME', 'PATH', 'TZ',
  'LOCALAPPDATA', 'APPDATA', 'USERPROFILE', 'TEMP', 'TMP', 'USER', 'USERNAME', 'SHELL'
# Variables the CI provides itself (they do not belong in .env.example)
$ENV_BUILTIN_PREFIX = '^(GITHUB|RUNNER|VERCEL|CF_PAGES)_'
# Keys left out of .env.example on purpose (script-local, deploy): "# memory-ignore: A B, C"
$ENV_IGNORE_RE = '(?m)^\s*#\s*memory-ignore:\s*(.+?)\s*$'
# Not overwritten when the repo already has them; only this line is added. eol=lf: a hook with CRLF does not run in sh.
$MERGE_LINES = @{ '.ignore' = '_archive/'; '.gitattributes' = '.githooks/** text eol=lf'; '.gitignore' = 'graphify-out/' }
# Setup files that name the archive on purpose, and tool ignore lists (they keep the tool out of the archive); not counted as code references.
$ARCHIVE_REF_EXCLUDES = ':(exclude)*.md', ':(exclude)*ignore', ':(exclude)eslint.config.*', ':(exclude).githooks', ':(exclude).claude/settings*.json'
$HANDOFF_META = '<!--\s*handoff\s*[:|]\s*([^|]*?)\s*\|\s*by:\s*([^|]*?)\s*\|\s*commit:\s*([^\s|]*)\s*-->'
# Session block that older Armada versions wrote into HANDOFF (contains the user's requests)
$AUTO_MARKER = '<!--\s*auto:start'

$Repo = (Resolve-Path -LiteralPath $Repo).Path

function Git { & (Get-Command git -CommandType Application -TotalCount 1) -C $Repo @args 2>$null } # Get-Command: PowerShell names are case-insensitive, so a plain "git" would call this function again

function Read-Text([string]$rel) {
  $p = Join-Path $Repo $rel
  if (Test-Path -LiteralPath $p -PathType Leaf) { return Get-Content -LiteralPath $p -Raw -Encoding utf8 }
  return $null
}

function Strip-Comments([string]$md) { [regex]::Replace($md, '<!--[\s\S]*?-->', '') }

# CANONICAL "## Exceptions": paths that look like an archive/copy by name but are active on purpose (e.g. `deploy/backup/`).
function Get-Exempt {
  $md = Read-Text 'docs/CANONICAL.md'
  if (-not $md) { return @() }
  $m = [regex]::Match((Strip-Comments $md), '(?ms)^##\s+[Ee]xceptions[^\n]*\n(.*?)(?=^## |\z)')
  if (-not $m.Success) { return @() }
  @([regex]::Matches($m.Groups[1].Value, '`([^`]+)`') | ForEach-Object { $_.Groups[1].Value.Trim().TrimEnd('/') } | Where-Object { $_ })
}

function Test-Exempt([string]$path, [string[]]$exempt) {
  foreach ($e in $exempt) {
    if ($path -ieq $e -or $path.StartsWith("$e/", [StringComparison]::OrdinalIgnoreCase)) { return $true }
  }
  return $false
}

# ---------------- init ----------------

function Find-Templates {
  foreach ($c in @((Join-Path $PSScriptRoot 'project'), (Join-Path $PSScriptRoot '../templates/project'))) {
    if (Test-Path -LiteralPath $c) { return (Resolve-Path -LiteralPath $c).Path }
  }
  throw "Template folder not found (project/ or ../templates/project/)."
}

function Claude-Section([string]$tplRoot) {
  $tpl = Join-Path $tplRoot '../project-CLAUDE.md'
  if (-not (Test-Path -LiteralPath $tpl)) { $tpl = Join-Path $PSScriptRoot 'project-CLAUDE.md' }
  if (-not (Test-Path -LiteralPath $tpl)) { return $null }
  $m = [regex]::Match((Get-Content -LiteralPath $tpl -Raw -Encoding utf8), '(?ms)^## Memory and archive.*?(?=^## |\z)')
  if ($m.Success) { return $m.Value.TrimEnd() }
  return $null
}

# LF line endings: if the repo keeps LF through .gitattributes, Add-Content would mix in CRLF.
function Append-Lf([string]$path, [string]$text) {
  $cur = [IO.File]::ReadAllText($path)
  $sep = if ($cur.Length -gt 0 -and -not $cur.EndsWith("`n")) { "`n" } else { '' }
  [IO.File]::AppendAllText($path, $sep + ($text -replace "`r`n", "`n") + "`n", [Text.UTF8Encoding]::new($false))
}

function Invoke-Init {
  $tplRoot = Find-Templates
  $now = Get-Date
  $head = Git rev-parse --short HEAD
  $vars = @{ '{{DATE}}' = $now.ToString('yyyy-MM-dd HH:mm'); '{{DAY}}' = $now.ToString('yyyy-MM-dd'); '{{DIRECTION}}' = $Direction; '{{COMMIT}}' = $(if ($head) { $head } else { '-' }); '{{DRILL}}' = $now.AddMonths(3).ToString('yyyy-MM-dd') }
  Get-ChildItem -LiteralPath $tplRoot -Recurse -File -Force | ForEach-Object {
    $rel = [IO.Path]::GetRelativePath($tplRoot, $_.FullName) -replace '\\', '/'
    $dest = Join-Path $Repo $rel
    if ($MERGE_LINES.ContainsKey($rel) -and (Test-Path -LiteralPath $dest)) {
      $line = $MERGE_LINES[$rel]
      if ((Get-Content -LiteralPath $dest -Raw) -notmatch "(?m)^\s*$([regex]::Escape($line))\s*$") {
        Append-Lf $dest $line
        Write-Host "  + ${rel}: added $line"
      }
      return
    }
    if ($rel -eq '.claude/settings.json' -and (Test-Path -LiteralPath $dest)) {
      $cur = Get-Content -LiteralPath $dest -Raw
      if ($cur -notmatch '_archive') {
        Write-Host "  ! .claude/settings.json exists: add to permissions.deny by hand → `"Read(**/_archive/**)`""
      }
      if ($cur -notmatch 'graphify') {
        Write-Host "  ! .claude/settings.json exists: add the graphify tip hooks (hooks.PreToolUse) by hand → $($_.FullName)"
      }
      return
    }
    if (Test-Path -LiteralPath $dest) { Write-Host "  = $rel exists, left alone"; return }
    New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
    $text = Get-Content -LiteralPath $_.FullName -Raw -Encoding utf8
    foreach ($k in $vars.Keys) { $text = $text.Replace($k, $vars[$k]) }
    # A clone with autocrlf has CRLF templates; commits failed in a repo with a mixed-line-ending=lf hook (2026-10-18)
    $text = $text -replace "`r`n", "`n"
    Set-Content -LiteralPath $dest -Value $text -Encoding utf8 -NoNewline
    Write-Host "  + $rel"
  }
  $claude = Join-Path $Repo 'CLAUDE.md'
  $section = Claude-Section $tplRoot
  if ($section -and (Test-Path -LiteralPath $claude)) {
    if ((Get-Content -LiteralPath $claude -Raw -Encoding utf8) -notmatch '## Memory and archive') {
      Append-Lf $claude "`n$section"
      Write-Host "  + CLAUDE.md: added the 'Memory and archive' section"
    }
  } elseif ($section) {
    Write-Host "  ! no CLAUDE.md: create it from the template (kit/templates/project-CLAUDE.md)"
  }
  Set-HookPath
  Set-Graphify
  Write-Host "Done. Next: pwsh project-memory.ps1 check `"$Repo`""
}

# Code graph: the commit/checkout hook rebuilds the graph from the AST only (no LLM). Installing the hook is idempotent;
# it writes only post-commit/post-checkout and leaves the pre-commit bridge alone.
function Set-Graphify {
  if (-not (Get-Command graphify -ErrorAction SilentlyContinue)) { Write-Host "  ! graphify not found: once installed, run 'graphify hook install' + 'graphify update .'"; return }
  if (-not (Git rev-parse --git-dir)) { return }
  Push-Location -LiteralPath $Repo
  try {
    & graphify hook install *> $null
    Write-Host "  + graphify hooks (post-commit, post-checkout)"
    if (-not (Test-Path -LiteralPath 'graphify-out/graph.json')) {
      & graphify update . *> $null
      if ($LASTEXITCODE -eq 0) { Write-Host "  + graphify-out/ (first code graph)" } else { Write-Host "  ! graphify update failed: run 'graphify update .' by hand" }
    }
  } finally { Pop-Location }
}

# Leaves core.hooksPath alone: that setting turns off .git/hooks (e.g. the graphify hooks) in every worktree, and
# branches without .githooks/ would run no hook at all. Instead it writes a bridge into the shared .git/hooks/pre-commit;
# the bridge runs .githooks/pre-commit if the committing worktree has one. Any other setup is not overwritten, only noted.
$HOOK_SHIM_MARK = 'memory-gate-bridge'
function Set-HookPath {
  if (-not (Test-Path -LiteralPath (Join-Path $Repo '.githooks/pre-commit'))) { return }
  $common = Git rev-parse --git-common-dir
  if (-not $common) { Write-Host "  ! not a git repo: memory gate not wired"; return }
  $cur = Git config --get core.hooksPath
  if ($cur -eq '.githooks') { return }
  if ($cur) { Write-Host "  ! core.hooksPath = '$cur': wire .githooks/pre-commit into that setup by hand"; return }
  if (-not [IO.Path]::IsPathRooted($common)) { $common = Join-Path $Repo $common }
  $dest = Join-Path $common 'hooks/pre-commit'
  if (Test-Path -LiteralPath $dest) {
    if ((Get-Content -LiteralPath $dest -Raw) -match $HOOK_SHIM_MARK) { return }
    Write-Host "  ! .git/hooks/pre-commit already exists: append this to it -> sh `"`$(git rev-parse --show-toplevel)/.githooks/pre-commit`" || exit 1"
    return
  }
  $body = @(
    '#!/bin/sh'
    "# $HOOK_SHIM_MARK (project-memory.ps1 init): runs .githooks/pre-commit of the committing worktree."
    '# core.hooksPath is not used; the other hooks in .git/hooks keep working.'
    'g="$(git rev-parse --show-toplevel)/.githooks/pre-commit"'
    '[ -f "$g" ] && exec sh "$g" "$@"'
    'exit 0'
  ) -join "`n"
  New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
  [IO.File]::WriteAllText($dest, "$body`n", [Text.UTF8Encoding]::new($false))
  Write-Host "  + .git/hooks/pre-commit (memory gate bridge; core.hooksPath left alone)"
}

# ---------------- check ----------------

$script:warn = [Collections.Generic.List[string]]::new()
$script:info = [Collections.Generic.List[string]]::new()
$script:block = [Collections.Generic.List[string]]::new()
function Warn([string]$m) { $script:warn.Add($m) }
function Info([string]$m) { $script:info.Add($m) }
# Block = warning + stops the commit in the pre-commit gate.
function Block([string]$m) { Warn $m; $script:block.Add($m) }
function Head-List($items) {
  $arr = @($items)
  $shown = ($arr | Select-Object -First $LIST_LIMIT) -join ', '
  if ($arr.Count -gt $LIST_LIMIT) { $shown += " … (+$($arr.Count - $LIST_LIMIT))" }
  return $shown
}

function Test-ArchiveDirs([string[]]$files) {
  $exempt = Get-Exempt
  $dirs = $files | ForEach-Object {
    $segs = $_ -split '/'
    for ($i = 0; $i -lt $segs.Count - 1; $i++) {
      if ($segs[$i] -match $ARCHIVE_SEGMENT -and -not ($i -eq 0 -and $segs[$i] -eq '_archive')) { ($segs[0..$i] -join '/'); break }
    }
  } | Sort-Object -Unique | Where-Object { -not (Test-Exempt $_ $exempt) }
  foreach ($d in $dirs) { Warn "Stray archive: $d/ → move it under _archive/YYYY-MM-short-name/ (/cleanup)" }

  $archived = $files | Where-Object { $p = $_; $_ -like '_archive/*' -or ($dirs | Where-Object { $p -like "$_/*" }) }
  $activeNames = @{}
  $files | Where-Object { $_ -notin $archived } | ForEach-Object { $activeNames[(Split-Path $_ -Leaf).ToLowerInvariant()] = $true }
  $twins = $archived | Where-Object { $activeNames.ContainsKey((Split-Path $_ -Leaf).ToLowerInvariant()) -and (Split-Path $_ -Leaf) -notmatch '^(README|WHY|index|package|package-lock|tsconfig)\.' }
  if ($twins) { Warn "Same file name in the archive and in active files (easy to mix up): $(Head-List $twins)" }

  foreach ($d in @('_archive') + @($dirs | Where-Object { $_ })) {
    $refs = Git grep -l -I -F -e "$d/" -- . ":(exclude)$d" @ARCHIVE_REF_EXCLUDES
    if ($refs) { Block "Code refers to the archive ($d/): $(Head-List $refs)" }
  }
}

function Test-TempNames([string[]]$files) {
  $exempt = Get-Exempt
  $hits = $files | Where-Object { $_ -notlike '_archive/*' -and (Split-Path $_ -Leaf) -match $TEMP_NAME -and -not (Test-Exempt $_ $exempt) }
  if ($hits) { Block "File named like a temp file or copy: $(Head-List $hits)" }
  if ($Gate) { return }
  foreach ($d in $TOOL_LEFTOVERS) {
    if (-not (Test-Path -LiteralPath (Join-Path $Repo $d))) { continue }
    Git check-ignore -q $d | Out-Null
    if ($LASTEXITCODE -ne 0) { Info "Tool leftover not in gitignore: $d/" }
  }
}

function Test-ClaudeMd {
  $md = Read-Text 'CLAUDE.md'
  if (-not $md) { Warn 'No CLAUDE.md (template: kit/templates/project-CLAUDE.md)'; return }
  $lines = @($md.TrimEnd() -split '\r?\n').Count
  if ($lines -gt $CLAUDE_MD_MAX_LINES) { Warn "CLAUDE.md has $lines lines (limit $CLAUDE_MD_MAX_LINES): move the detail to docs/ or a skill" }
}

# CLAUDE.md must name the verification command an agent runs before it says "done".
function Test-Commands {
  $md = Read-Text 'CLAUDE.md'
  if (-not $md) { return }
  $m = [regex]::Match((Strip-Comments $md), '(?ms)^##\s+Commands\s*$(.*?)(?=^##\s|\z)')
  if (-not $m.Success) { Warn "CLAUDE.md has no '## Commands' section (verify/test/build line)"; return }
  if ($m.Groups[1].Value -notmatch '(?i)\b(verify|test|build)\b') { Warn "CLAUDE.md Commands: no verify/test/build line" }
}

function Test-ClaudePaths([string[]]$files) {
  $md = Read-Text 'CLAUDE.md'
  if (-not $md) { return }
  $names = @{}
  $files | ForEach-Object { $names[(Split-Path $_ -Leaf).ToLowerInvariant()] = $true }
  $dead = [regex]::Matches($md, '`([^`\s<>*{}$|]+)`') | ForEach-Object { $_.Groups[1].Value -replace ':\d+$', '' } |
    Where-Object { $_ -notmatch '^(https?:|~|-|/|@|_archive|\.\.?$)' -and $_ -notmatch '^[A-Za-z]:|YYYY|…|\.\.\.' } | Sort-Object -Unique |
    Where-Object {
      $p = $_.TrimEnd('/')
      if (Test-Path -LiteralPath (Join-Path $Repo $p)) { return $false }
      if ($p.Contains('/')) { return Test-Path -LiteralPath (Join-Path $Repo ($p -split '/')[0]) }
      return ($p -match $FILE_EXT) -and -not $names.ContainsKey($p.ToLowerInvariant())
    }
  if ($dead) { Warn "Path in CLAUDE.md not found: $(Head-List $dead)" }
}

function Test-Decisions([string[]]$files) {
  $md = Read-Text 'docs/DECISIONS.md'
  $others = $files | Where-Object { $_ -ine 'docs/DECISIONS.md' -and $_ -notlike '_archive/*' -and (Split-Path $_ -Leaf) -match '(?i)^(decisions?|adr[-_]?\d*)\b.*\.md$' }
  if ($others) { Info "There is another decision source (there should be one): $(Head-List $others)" }
  if (-not $md) { return }
  $rows = (Strip-Comments $md) -split '\r?\n' | Where-Object { $_.Trim().StartsWith('|') }
  $header = $rows | Where-Object { $_ -match '(?i)\|\s*decision\s*\|' } | Select-Object -First 1
  if (-not $header) { return }
  $cols = ($header.Trim().Trim('|') -split '\|') | ForEach-Object { $_.Trim().ToLowerInvariant() }
  $statusIdx = [array]::IndexOf($cols, 'status')
  if ($statusIdx -lt 0) { Block "DECISIONS: no Status column; every row counts as valid (add ACTIVE/SUPERSEDED)"; return }
  $body = $rows | Where-Object { $_ -ne $header -and $_ -notmatch '^\|?[\s:|-]+\|?$' }
  $bad = $body | Where-Object {
    $c = ($_.Trim().Trim('|') -split '\|')
    $s = if ($statusIdx -lt $c.Count) { $c[$statusIdx].Trim() } else { '' }
    $s -notmatch '(?i)^(ACTIVE|SUPERSEDED)$'
  }
  if ($bad) { Block "DECISIONS: rows whose status is not ACTIVE/SUPERSEDED: $(@($bad).Count)" }
}

function Test-DocStatus([string[]]$files) {
  $docs = $files | Where-Object { $_ -like 'docs/*.md' -and $_ -notmatch '(?i)/(HANDOFF|DECISIONS|CANONICAL|LESSONS|LICENSES)\.md$' }
  $docs = $docs | Where-Object { -not (($_ -split '/') -match $ARCHIVE_SEGMENT) }
  $missing = $docs | Where-Object {
    $t = Read-Text $_
    -not $t -or ($t.Substring(0, [Math]::Min(400, $t.Length)) -notmatch '<!--\s*status:\s*(active|archived)')
  }
  if (-not $missing) { return }
  $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  $labeled = @($missing) | Select-Object -First $LIST_LIMIT | ForEach-Object {
    $ct = Git log -1 --format=%ct -- $_
    if ($ct) { "$_ ($([int](($now - [long]$ct) / 86400))d)" } else { "$_ (not committed)" }
  }
  $extra = if (@($missing).Count -gt $LIST_LIMIT) { " … (+$(@($missing).Count - $LIST_LIMIT))" } else { '' }
  Warn "Doc without a status header (<!-- status: active|archived -->): $($labeled -join ', ')$extra"
}

function Test-Canonical {
  $md = Read-Text 'docs/CANONICAL.md'
  if (-not $md) { Info 'No docs/CANONICAL.md: assets such as logo/colors/schema have no single valid path defined'; return }
  $today = (Get-Date).Date
  foreach ($line in ((Strip-Comments $md) -split '\r?\n')) {
    $m = [regex]::Match($line, '^\s*[-*]\s*(\d{4}-\d{2}-\d{2})\s*\|\s*(.+)$')
    if (-not $m.Success) { continue }
    try { $left = ([datetime]::ParseExact($m.Groups[1].Value, 'yyyy-MM-dd', $null) - $today).Days }
    catch { Warn "CANONICAL: cannot read the date: $($m.Groups[1].Value) $($m.Groups[2].Value)"; continue }
    if ($left -lt 0) { Warn "Expiring: $($m.Groups[1].Value) $($m.Groups[2].Value): EXPIRED" }
    elseif ($left -le $EXPIRY_WARN_DAYS) { Warn "Expiring: $($m.Groups[1].Value) $($m.Groups[2].Value): $left days left" }
  }
}

function Test-Handoff {
  $md = Read-Text 'docs/HANDOFF.md'
  if (-not $md) { Warn 'No docs/HANDOFF.md (project-memory.ps1 init)'; return }
  $m = [regex]::Match($md, $HANDOFF_META)
  if (-not $m.Success) { Warn 'HANDOFF: no header line (<!-- handoff: date | by: … | commit: … -->)'; return }
  try { $age = ((Get-Date) - [datetime]::Parse($m.Groups[1].Value)).Days }
  catch { Warn "HANDOFF: cannot read the date ($($m.Groups[1].Value))"; return }
  $commit = $m.Groups[3].Value
  $since = if ($commit -and $commit -ne '-') { Git rev-list --count "$commit..HEAD" } else { $null }
  if ($age -ge $STALE_HANDOFF_DAYS -or ([int]$since -ge $STALE_HANDOFF_COMMITS)) {
    Warn "HANDOFF is stale: $age days$(if ($since) { ", $since commits" }) (by: $($m.Groups[2].Value)). Run /handoff when the work is done."
  }
}

function Test-EnvExample {
  $vars = Git grep -h -o -I -E 'process\.env\.[A-Z][A-Z0-9_]+|import\.meta\.env\.[A-Z][A-Z0-9_]+|getenv\(.[A-Z][A-Z0-9_]+|environ\[.[A-Z][A-Z0-9_]+' -- . ':(exclude)_archive' |
    ForEach-Object { ($_ -split '[.(\[''"]')[-1] } | Where-Object { $_ -and $_ -notin $ENV_BUILTINS -and $_ -notmatch $ENV_BUILTIN_PREFIX } | Sort-Object -Unique
  if (-not $vars) { return }
  $example = Read-Text '.env.example'
  if (-not $example) { Info "The code uses $(@($vars).Count) environment variables but there is no .env.example"; return }
  $keys = [regex]::Matches($example, '(?m)^\s*([A-Z][A-Z0-9_]*)\s*=') | ForEach-Object { $_.Groups[1].Value }
  $ignored = [regex]::Matches($example, $ENV_IGNORE_RE) | ForEach-Object { $_.Groups[1].Value -split '[\s,]+' } | Where-Object { $_ }
  $missing = $vars | Where-Object { $_ -notin $keys -and $_ -notin $ignored }
  if ($missing) { Warn "Keys missing from .env.example: $(Head-List $missing) (left out on purpose: '# memory-ignore: A B')" }
}

function Test-BigFiles {
  $big = Git ls-tree -r -l HEAD | ForEach-Object {
    $m = [regex]::Match($_, '^\S+\s+blob\s+\S+\s+(\d+)\t(.+)$')
    if ($m.Success -and [long]$m.Groups[1].Value -gt $BIG_FILE_BYTES) { "$($m.Groups[2].Value) ($([int]([long]$m.Groups[1].Value / 1MB))MB)" }
  }
  if ($big) { Info "Big files in the repo (if archived: git tag + delete): $(Head-List $big)" }
}

function Test-Graphify {
  if (-not (Get-Command graphify -ErrorAction SilentlyContinue)) { return }
  $common = Git rev-parse --git-common-dir
  if (-not [IO.Path]::IsPathRooted($common)) { $common = Join-Path $Repo $common }
  $hook = Join-Path $common 'hooks/post-commit'
  if (-not ((Test-Path -LiteralPath $hook) -and (Get-Content -LiteralPath $hook -Raw) -match 'graphify-hook-start')) { Info "No graphify hook: graphify hook install" }
  if (-not (Test-Path -LiteralPath (Join-Path $Repo 'graphify-out/graph.json'))) { Info "No graphify graph: graphify update ."; return }
  Git check-ignore -q graphify-out | Out-Null
  if ($LASTEXITCODE -ne 0) { Info "graphify-out/ is not in gitignore (absolute paths + a big file would be committed)" }
}

# Reports only, never deletes: a broken entry is cleared with git worktree prune after its owner has looked and decided.
function Test-Worktrees {
  $broken = @()
  $path = $null; $flag = $null
  foreach ($line in @(Git worktree list --porcelain) + '') {
    if ($line -match '^worktree (.+)$') { $path = $Matches[1]; $flag = $null }
    elseif ($line -match '^prunable') { $flag = 'prunable' }
    elseif ($line -eq '' -and $path) {
      if (-not $flag -and -not (Test-Path -LiteralPath $path)) { $flag = 'folder missing' }
      if ($flag) { $broken += "$path ($flag)" }
      $path = $null
    }
  }
  if ($broken) { Warn "Broken git worktree: $(Head-List $broken) (look first, then git worktree prune)" }
}

function Test-AutoBlock([switch]$Staged) {
  # Older Armada versions wrote the user's requests into HANDOFF at session end; that block must not be committed.
  if ($Staged) {
    if (-not (Git diff --cached --name-only -- 'docs/HANDOFF.md')) { return }
    $md = (Git show ':docs/HANDOFF.md') -join "`n"
  } else { $md = Read-Text 'docs/HANDOFF.md' }
  if (-not $md -or $md -notmatch $AUTO_MARKER) { return }
  $m = "HANDOFF contains an automatic session block (<!-- auto:start --> … <!-- auto:end -->, the user's requests). Delete the block; Armada now writes it to .git/armada-handoff-auto.md"
  if ($Staged) { Block $m } else { Warn $m }
}

function Invoke-Gate {
  # What gets committed is the index; untracked files are not the gate's business.
  $files = @(Git ls-files -c)
  Test-Decisions $files
  Test-ArchiveDirs $files
  Test-AutoBlock -Staged
  # The name rule covers only files added/renamed in this commit: old names are a check warning and do not lock every commit.
  Test-TempNames @(Git -c core.quotepath=off diff --cached --name-only --diff-filter=AR)
  if ($script:block.Count -eq 0) { Write-Host "Memory gate: clean"; return }
  Write-Host "The memory gate stopped the commit ($Repo):" -ForegroundColor Red
  $script:block | ForEach-Object { Write-Host "  [BLOCK] $_" -ForegroundColor Red }
  Write-Host "Fix: /cleanup (misleading name but active on purpose: CANONICAL '## Exceptions'). To bypass on purpose: git commit --no-verify"
  exit 1
}

function Invoke-Check {
  if (-not (Git rev-parse --show-toplevel)) { throw "$Repo is not a git repo." }
  if ($Gate) { Invoke-Gate; return }
  $files = @(Git ls-files -co --exclude-standard)
  Test-Handoff
  Test-AutoBlock
  Test-Decisions $files
  Test-Canonical
  Test-ArchiveDirs $files
  Test-DocStatus $files
  Test-ClaudeMd
  Test-Commands
  Test-ClaudePaths $files
  Test-TempNames $files
  Test-EnvExample
  Test-BigFiles
  Test-Graphify
  Test-Worktrees
  Write-Host "Memory check: $Repo"
  $script:warn | ForEach-Object { Write-Host "  [WARN] $_" -ForegroundColor Yellow }
  $script:info | ForEach-Object { Write-Host "  [info] $_" -ForegroundColor DarkGray }
  Write-Host "Summary: $($script:warn.Count) warnings, $($script:info.Count) info"
  if ($Strict -and $script:warn.Count -gt 0) { exit 1 }
}

switch ($Command) {
  'init' { Invoke-Init }
  'check' { Invoke-Check }
}
