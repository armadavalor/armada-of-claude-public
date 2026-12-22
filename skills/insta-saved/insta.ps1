<#
  insta-saved helper: keeps the Instagram collection index (~/.claude/insta/<slug>.jsonl).
  Does not touch the browser; it parses the read_page output the agent saved.

  pwsh insta.ps1 add  -Collection <slug> -InputFile <read_page.txt> [-DryRun]
  pwsh insta.ps1 list -Collection <slug>[,<slug>] [-Days 7]
  Index folder: $env:INSTA_DIR (for tests), otherwise ~/.claude/insta
#>
param(
  [Parameter(Mandatory, Position = 0)][ValidateSet('add', 'list')][string]$Command,
  [Parameter(Mandatory)][string[]]$Collection,
  [string]$InputFile,
  [int]$Days = 7,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$indexDir = if ($env:INSTA_DIR) { $env:INSTA_DIR } else { Join-Path $HOME '.claude/insta' }

function Read-Index([string]$slug) {
  $path = Join-Path $indexDir "$slug.jsonl"
  if (-not (Test-Path $path)) { return @() }
  @(Get-Content $path -Encoding utf8 | Where-Object { $_.Trim() } | ForEach-Object { $_ | ConvertFrom-Json })
}

# read_page lines: link [ref_N] href="/<author>/(reel|p)/<code>/"  followed by  image "<alt>" [ref_M]
function Get-Posts([string[]]$lines) {
  $posts = [System.Collections.Generic.List[object]]::new()
  $seen = @{}
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -notmatch 'href="/([^/"]+)/(reel|p)/([^/"]+)/"') { continue }
    $author, $type, $code = $Matches[1], $Matches[2], $Matches[3]
    if ($seen.ContainsKey($code)) { continue }
    $seen[$code] = $true
    $alt = ''
    if ($i + 1 -lt $lines.Count -and $lines[$i + 1] -match '^\s*image "(.*)" \[ref_\d+\]\s*$') {
      $alt = $Matches[1] -replace '\\"', '"'
    }
    $posts.Add([ordered]@{
        shortcode = $code
        url       = "https://www.instagram.com/$author/$type/$code/"
        author    = $author
        type      = $(if ($type -eq 'reel') { 'reel' } else { 'post' })
        caption   = $alt
      })
  }
  , $posts
}

if ($Command -eq 'add') {
  if ($Collection.Count -ne 1) { throw 'add takes a single collection.' }
  if (-not $InputFile -or -not (Test-Path $InputFile)) { throw "Input file not found: $InputFile" }
  $slug = $Collection[0]
  $existing = Read-Index $slug
  $baseline = $existing.Count -eq 0
  $known = @{}
  foreach ($k in $existing) { $known[$k.shortcode] = $true }

  $posts = Get-Posts (Get-Content $InputFile -Encoding utf8)
  if ($posts.Count -eq 0) { throw 'No post links in the input (is it read_page output? is Instagram signed in?).' }

  # The list is in save order (newest on top): everything before the first known code is new.
  $new = [System.Collections.Generic.List[object]]::new()
  $reached = $false
  foreach ($p in $posts) {
    if ($known.ContainsKey($p.shortcode)) { $reached = $true; break }
    $new.Add($p)
  }
  $today = (Get-Date).ToString('yyyy-MM-dd')
  if (-not $DryRun -and $new.Count) {
    New-Item -ItemType Directory -Force $indexDir | Out-Null
    $lines = foreach ($p in $new) {
      $p.first_seen = $today
      $p.baseline = $baseline
      $p | ConvertTo-Json -Compress
    }
    Add-Content -Path (Join-Path $indexDir "$slug.jsonl") -Value $lines -Encoding utf8
  }
  $status = if ($baseline) { 'baseline' } elseif ($reached) { 'reached-known' } else { 'continue' }
  "STATUS: $status"
  "NEW: $($new.Count)$(if ($DryRun) { ' (dry run, not written)' })"
  foreach ($p in $new) { "- [$($p.type)] @$($p.author) $($p.url) | $($p.caption)" }
  if (-not $baseline -and $new.Count -eq 0) { 'nothing new' }
  return
}

# list
$cutoff = (Get-Date).Date.AddDays(-$Days).ToString('yyyy-MM-dd')
foreach ($slug in $Collection) {
  $records = Read-Index $slug
  if ($records.Count -eq 0) { "## ${slug}: no index, scan first."; continue }
  $baselines = @($records | Where-Object baseline)
  $baselineDate = ($baselines | Select-Object -First 1).first_seen
  $recent = @($records | Where-Object { -not $_.baseline -and $_.first_seen -ge $cutoff })
  "## ${slug}: $($recent.Count) new in the last $Days days ($($records.Count) total)"
  if ($baselines.Count) { "NOTE: $($baselines.Count) posts from the $baselineDate scan are the baseline; their save date is unknown, so they are not counted." }
  foreach ($p in $recent) { "- $($p.first_seen) [$($p.type)] @$($p.author) $($p.url) | $($p.caption)" }
}
