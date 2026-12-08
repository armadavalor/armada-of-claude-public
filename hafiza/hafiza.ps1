#Requires -Version 7
<#
.SYNOPSIS
  Proje hafızası ve arşiv düzeni: kurulum + sıfır-token sağlık kontrolü.
.EXAMPLE
  pwsh hafiza.ps1 kur "C:\dev\my-game" -Yon "Kazı + ilerleme oyunu"
  pwsh hafiza.ps1 kontrol "C:\dev\my-game"
  pwsh hafiza.ps1 kontrol "C:\dev\my-game" -Kapi
.NOTES
  Armada of Claude hafıza düzeni.
  kur      : docs/DEVIR, KARARLAR, KANONIK, DERSLER, LISANSLAR + _arsiv/README + .ignore
             + .githooks/pre-commit (ortak .git/hooks/pre-commit köprüsüyle bağlar; core.hooksPath'e
             dokunmaz, mevcut kancalar korunur) + .claude/settings.json (_arsiv okuma yasağı, graphify
             ipucu kancaları) + .gitignore (graphify-out/). graphify PATH'teyse: hook install + ilk grafik.
             Var olan dosyaya dokunmaz.
  kontrol  : yalnız okur ve raporlar; hiçbir dosyayı değiştirmez. .env dosyalarını okumaz.
  -Kapi    : pre-commit kapısı. Yalnız engelleyici kuralları çalıştırır, ihlal varsa exit 1.
#>
param(
  [Parameter(Mandatory, Position = 0)][ValidateSet('kur', 'kontrol')][string]$Komut,
  [Parameter(Position = 1)][string]$Repo = (Get-Location).Path,
  [string]$Yon = '—',
  [switch]$Strict,
  [switch]$Kapi
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$STALE_DEVIR_DAYS = 7
$STALE_DEVIR_COMMITS = 10
$EXPIRY_WARN_DAYS = 30
$BIG_FILE_BYTES = 10MB
$LIST_LIMIT = 8
$CLAUDE_MD_MAX_LINES = 60  # 2026-12-02 taraması: uzun CLAUDE.md her turda bağlam yer
$ARCHIVE_SEGMENT = '^(_?archives?|_?arsiv|_?arşiv|old|_old|eski|legacy|backups?|yedek|deprecated|bak)$'
$TEMP_NAME = '(?i)(\bcopy\b|kopya|\(\d+\)|[-_. ](old|eski|bak|tmp|temp|yedek|backup|deneme)([-_. ]|$)|[-_. ]final([-_. ]|$)|^(tmp|temp|deneme)[-_.])'
$FILE_EXT = '(?i)\.(md|mdx|ts|tsx|js|jsx|mjs|cjs|json|jsonc|ps1|sh|lua|luau|py|toml|ya?ml|txt|css|scss|html|svg|png|jpe?g|webp|sql|env|example)$'
$TOOL_LEFTOVERS = '.playwright-mcp', '.codex-draft', '.impeccable', '.taskmaster', '.obsidian', '_scratch', 'scratch', 'tmp', 'temp', '.tmp'
$ENV_BUILTINS = 'NODE_ENV', 'CI', 'DEV', 'PROD', 'MODE', 'BASE_URL', 'SSR', 'PORT', 'HOME', 'PATH', 'TZ',
  'LOCALAPPDATA', 'APPDATA', 'USERPROFILE', 'TEMP', 'TMP', 'USER', 'USERNAME', 'SHELL'
# CI'nin kendi verdiği değişkenler (.env.example'a girmez)
$ENV_BUILTIN_PREFIX = '^(GITHUB|RUNNER|VERCEL|CF_PAGES)_'
# .env.example'da bilerek yazılmayan anahtarlar (betik-yerel, deploy): "# hafiza-yoksay: A B, C"
$ENV_IGNORE_RE = '(?m)^\s*#\s*hafiza-yoksay:\s*(.+?)\s*$'
# Repoda zaten varsa üzerine yazılmaz; yalnız bu satır eklenir. eol=lf: CRLF'li hook sh'de çalışmaz.
$MERGE_LINES = @{ '.ignore' = '_arsiv/'; '.gitattributes' = '.githooks/** text eol=lf'; '.gitignore' = 'graphify-out/' }
# Arşivi bilerek anan kurulum dosyaları ve araç ignore listeleri (aracı arşivden uzak tutar); kod referansı sayılmaz.
$ARCHIVE_REF_EXCLUDES = ':(exclude)*.md', ':(exclude)*ignore', ':(exclude)eslint.config.*', ':(exclude).githooks', ':(exclude).claude/settings*.json'
$DEVIR_META = '<!--\s*devir\s*[:|]\s*([^|]*?)\s*\|\s*yazan:\s*([^|]*?)\s*\|\s*commit:\s*([^\s|]*)\s*-->'
# Eski Armada'nın DEVIR'e yazdığı oturum bloğu (kullanıcı istekleri içerir)
$AUTO_MARKER = '<!--\s*oto:ba'

$Repo = (Resolve-Path -LiteralPath $Repo).Path

function Git { & (Get-Command git -CommandType Application -TotalCount 1) -C $Repo @args 2>$null } # Get-Command: ad cakismasi (PowerShell harf duyarsiz) kendini cagirmasin

function Read-Text([string]$rel) {
  $p = Join-Path $Repo $rel
  if (Test-Path -LiteralPath $p -PathType Leaf) { return Get-Content -LiteralPath $p -Raw -Encoding utf8 }
  return $null
}

function Strip-Comments([string]$md) { [regex]::Replace($md, '<!--[\s\S]*?-->', '') }

# KANONIK "## İstisna": adı arşiv/kopya gibi görünen ama bilerek aktif yollar (ör. `deploy/backup/`).
function Get-Exempt {
  $md = Read-Text 'docs/KANONIK.md'
  if (-not $md) { return @() }
  $m = [regex]::Match((Strip-Comments $md), '(?ms)^##\s+[İI]stisna[^\n]*\n(.*?)(?=^## |\z)')
  if (-not $m.Success) { return @() }
  @([regex]::Matches($m.Groups[1].Value, '`([^`]+)`') | ForEach-Object { $_.Groups[1].Value.Trim().TrimEnd('/') } | Where-Object { $_ })
}

function Test-Exempt([string]$path, [string[]]$exempt) {
  foreach ($e in $exempt) {
    if ($path -ieq $e -or $path.StartsWith("$e/", [StringComparison]::OrdinalIgnoreCase)) { return $true }
  }
  return $false
}

# ---------------- kur ----------------

function Find-Templates {
  foreach ($c in @((Join-Path $PSScriptRoot 'project'), (Join-Path $PSScriptRoot '../templates/project'))) {
    if (Test-Path -LiteralPath $c) { return (Resolve-Path -LiteralPath $c).Path }
  }
  throw "Şablon klasörü bulunamadı (project/ veya ../templates/project/)."
}

function Claude-Section([string]$tplRoot) {
  $tpl = Join-Path $tplRoot '../project-CLAUDE.md'
  if (-not (Test-Path -LiteralPath $tpl)) { $tpl = Join-Path $PSScriptRoot 'project-CLAUDE.md' }
  if (-not (Test-Path -LiteralPath $tpl)) { return $null }
  $m = [regex]::Match((Get-Content -LiteralPath $tpl -Raw -Encoding utf8), '(?ms)^## Hafıza ve arşiv.*?(?=^## |\z)')
  if ($m.Success) { return $m.Value.TrimEnd() }
  return $null
}

# Satır sonu LF: repo .gitattributes ile LF tutuyorsa Add-Content'in CRLF'i karışmasın.
function Append-Lf([string]$path, [string]$text) {
  $cur = [IO.File]::ReadAllText($path)
  $sep = if ($cur.Length -gt 0 -and -not $cur.EndsWith("`n")) { "`n" } else { '' }
  [IO.File]::AppendAllText($path, $sep + ($text -replace "`r`n", "`n") + "`n", [Text.UTF8Encoding]::new($false))
}

function Invoke-Kur {
  $tplRoot = Find-Templates
  $now = Get-Date
  $head = Git rev-parse --short HEAD
  $vars = @{ '{{TARIH}}' = $now.ToString('yyyy-MM-dd HH:mm'); '{{GUN}}' = $now.ToString('yyyy-MM-dd'); '{{YON}}' = $Yon; '{{COMMIT}}' = $(if ($head) { $head } else { '-' }); '{{TATBIKAT}}' = $now.AddMonths(3).ToString('yyyy-MM-dd') }
  Get-ChildItem -LiteralPath $tplRoot -Recurse -File -Force | ForEach-Object {
    $rel = [IO.Path]::GetRelativePath($tplRoot, $_.FullName) -replace '\\', '/'
    $dest = Join-Path $Repo $rel
    if ($MERGE_LINES.ContainsKey($rel) -and (Test-Path -LiteralPath $dest)) {
      $line = $MERGE_LINES[$rel]
      if ((Get-Content -LiteralPath $dest -Raw) -notmatch "(?m)^\s*$([regex]::Escape($line))\s*$") {
        Append-Lf $dest $line
        Write-Host "  + ${rel}: $line eklendi"
      }
      return
    }
    if ($rel -eq '.claude/settings.json' -and (Test-Path -LiteralPath $dest)) {
      $cur = Get-Content -LiteralPath $dest -Raw
      if ($cur -notmatch '_arsiv') {
        Write-Host "  ! .claude/settings.json var: permissions.deny'a elle ekle → `"Read(**/_arsiv/**)`""
      }
      if ($cur -notmatch 'graphify') {
        Write-Host "  ! .claude/settings.json var: graphify ipucu kancalarını (hooks.PreToolUse) elle ekle → $($_.FullName)"
      }
      return
    }
    if (Test-Path -LiteralPath $dest) { Write-Host "  = $rel var, dokunulmadı"; return }
    New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
    $text = Get-Content -LiteralPath $_.FullName -Raw -Encoding utf8
    foreach ($k in $vars.Keys) { $text = $text.Replace($k, $vars[$k]) }
    # autocrlf'li klonda şablon CRLF gelir; mixed-line-ending=lf kancalı repoda commit düşüyordu (2026-10-18)
    $text = $text -replace "`r`n", "`n"
    Set-Content -LiteralPath $dest -Value $text -Encoding utf8 -NoNewline
    Write-Host "  + $rel"
  }
  $claude = Join-Path $Repo 'CLAUDE.md'
  $section = Claude-Section $tplRoot
  if ($section -and (Test-Path -LiteralPath $claude)) {
    if ((Get-Content -LiteralPath $claude -Raw -Encoding utf8) -notmatch '## Hafıza ve arşiv') {
      Append-Lf $claude "`n$section"
      Write-Host "  + CLAUDE.md: 'Hafıza ve arşiv' bölümü eklendi"
    }
  } elseif ($section) {
    Write-Host "  ! CLAUDE.md yok: şablondan oluştur (kit/templates/project-CLAUDE.md)"
  }
  Set-HookPath
  Set-Graphify
  Write-Host "Kuruldu. Sonra: pwsh hafiza.ps1 kontrol `"$Repo`""
}

# Kod grafiği: commit/checkout kancası grafiği yalnız AST'den yeniden kurar (LLM yok). Kanca kurulumu idempotent;
# yalnız post-commit/post-checkout yazar, pre-commit köprüsüne dokunmaz.
function Set-Graphify {
  if (-not (Get-Command graphify -ErrorAction SilentlyContinue)) { Write-Host "  ! graphify yok: kurulunca 'graphify hook install' + 'graphify update .'"; return }
  if (-not (Git rev-parse --git-dir)) { return }
  Push-Location -LiteralPath $Repo
  try {
    & graphify hook install *> $null
    Write-Host "  + graphify kancaları (post-commit, post-checkout)"
    if (-not (Test-Path -LiteralPath 'graphify-out/graph.json')) {
      & graphify update . *> $null
      if ($LASTEXITCODE -eq 0) { Write-Host "  + graphify-out/ (ilk kod grafiği)" } else { Write-Host "  ! graphify update başarısız: elle 'graphify update .'" }
    }
  } finally { Pop-Location }
}

# core.hooksPath'e dokunmaz: o ayar .git/hooks'u (ör. graphify kancaları) tüm worktree'lerde kapatır,
# .githooks/ taşımayan dallarda da hiç kanca çalışmaz. Onun yerine ortak .git/hooks/pre-commit'e köprü yazar;
# köprü, commit atılan worktree'de .githooks/pre-commit varsa onu çalıştırır. Başka düzen varsa ezmez, not düşer.
$HOOK_SHIM_MARK = 'hafiza-kapisi-kopru'
function Set-HookPath {
  if (-not (Test-Path -LiteralPath (Join-Path $Repo '.githooks/pre-commit'))) { return }
  $common = Git rev-parse --git-common-dir
  if (-not $common) { Write-Host "  ! git deposu değil: hafıza kapısı bağlanmadı"; return }
  $cur = Git config --get core.hooksPath
  if ($cur -eq '.githooks') { return }
  if ($cur) { Write-Host "  ! core.hooksPath = '$cur': .githooks/pre-commit'i o düzene elle bağla"; return }
  if (-not [IO.Path]::IsPathRooted($common)) { $common = Join-Path $Repo $common }
  $dest = Join-Path $common 'hooks/pre-commit'
  if (Test-Path -LiteralPath $dest) {
    if ((Get-Content -LiteralPath $dest -Raw) -match $HOOK_SHIM_MARK) { return }
    Write-Host "  ! .git/hooks/pre-commit zaten var: sonuna şunu ekle -> sh `"`$(git rev-parse --show-toplevel)/.githooks/pre-commit`" || exit 1"
    return
  }
  $body = @(
    '#!/bin/sh'
    "# $HOOK_SHIM_MARK (hafiza.ps1 kur): commit atılan worktree'nin .githooks/pre-commit'ini çalıştırır."
    '# core.hooksPath kullanılmaz; .git/hooks altındaki diğer kancalar çalışmaya devam eder.'
    'g="$(git rev-parse --show-toplevel)/.githooks/pre-commit"'
    '[ -f "$g" ] && exec sh "$g" "$@"'
    'exit 0'
  ) -join "`n"
  New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
  [IO.File]::WriteAllText($dest, "$body`n", [Text.UTF8Encoding]::new($false))
  Write-Host "  + .git/hooks/pre-commit (hafıza kapısı köprüsü; core.hooksPath'e dokunulmadı)"
}

# ---------------- kontrol ----------------

$script:warn = [Collections.Generic.List[string]]::new()
$script:info = [Collections.Generic.List[string]]::new()
$script:block = [Collections.Generic.List[string]]::new()
function Warn([string]$m) { $script:warn.Add($m) }
function Info([string]$m) { $script:info.Add($m) }
# Engel = uyarı + pre-commit kapısında commit'i durdurur.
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
      if ($segs[$i] -match $ARCHIVE_SEGMENT -and -not ($i -eq 0 -and $segs[$i] -eq '_arsiv')) { ($segs[0..$i] -join '/'); break }
    }
  } | Sort-Object -Unique | Where-Object { -not (Test-Exempt $_ $exempt) }
  foreach ($d in $dirs) { Warn "Dağınık arşiv: $d/ → _arsiv/YYYY-MM-ad/ altına taşınmalı (/temizlik)" }

  $archived = $files | Where-Object { $p = $_; $_ -like '_arsiv/*' -or ($dirs | Where-Object { $p -like "$_/*" }) }
  $activeNames = @{}
  $files | Where-Object { $_ -notin $archived } | ForEach-Object { $activeNames[(Split-Path $_ -Leaf).ToLowerInvariant()] = $true }
  $twins = $archived | Where-Object { $activeNames.ContainsKey((Split-Path $_ -Leaf).ToLowerInvariant()) -and (Split-Path $_ -Leaf) -notmatch '^(README|NEDEN|index|package|package-lock|tsconfig)\.' }
  if ($twins) { Warn "Arşivde ve aktifte aynı adlı dosya (karışma riski): $(Head-List $twins)" }

  foreach ($d in @('_arsiv') + @($dirs | Where-Object { $_ })) {
    $refs = Git grep -l -I -F -e "$d/" -- . ":(exclude)$d" @ARCHIVE_REF_EXCLUDES
    if ($refs) { Block "Kod arşive referans veriyor ($d/): $(Head-List $refs)" }
  }
}

function Test-TempNames([string[]]$files) {
  $exempt = Get-Exempt
  $hits = $files | Where-Object { $_ -notlike '_arsiv/*' -and (Split-Path $_ -Leaf) -match $TEMP_NAME -and -not (Test-Exempt $_ $exempt) }
  if ($hits) { Block "Geçici/kopya adlı dosya: $(Head-List $hits)" }
  if ($Kapi) { return }
  foreach ($d in $TOOL_LEFTOVERS) {
    if (-not (Test-Path -LiteralPath (Join-Path $Repo $d))) { continue }
    Git check-ignore -q $d | Out-Null
    if ($LASTEXITCODE -ne 0) { Info "Araç artığı gitignore'da değil: $d/" }
  }
}

function Test-ClaudeMd {
  $md = Read-Text 'CLAUDE.md'
  if (-not $md) { Warn 'CLAUDE.md yok (şablon: kit/templates/project-CLAUDE.md)'; return }
  $lines = @($md.TrimEnd() -split '\r?\n').Count
  if ($lines -gt $CLAUDE_MD_MAX_LINES) { Warn "CLAUDE.md $lines satır (sınır $CLAUDE_MD_MAX_LINES): ayrıntıyı docs/ ya da skill'e taşı" }
}

# Ajan "bitti" demeden önce koşacağı doğrulama komutu CLAUDE.md'de yazılı olmalı.
function Test-Commands {
  $md = Read-Text 'CLAUDE.md'
  if (-not $md) { return }
  $m = [regex]::Match((Strip-Comments $md), '(?ms)^##\s+Komutlar\s*$(.*?)(?=^##\s|\z)')
  if (-not $m.Success) { Warn "CLAUDE.md'de '## Komutlar' bölümü yok (verify/test/build satırı)"; return }
  if ($m.Groups[1].Value -notmatch '(?i)\b(verify|test|build)\b') { Warn "CLAUDE.md Komutlar: verify/test/build satırı yok" }
}

function Test-ClaudePaths([string[]]$files) {
  $md = Read-Text 'CLAUDE.md'
  if (-not $md) { return }
  $names = @{}
  $files | ForEach-Object { $names[(Split-Path $_ -Leaf).ToLowerInvariant()] = $true }
  $dead = [regex]::Matches($md, '`([^`\s<>*{}$|]+)`') | ForEach-Object { $_.Groups[1].Value -replace ':\d+$', '' } |
    Where-Object { $_ -notmatch '^(https?:|~|-|/|@|_arsiv|\.\.?$)' -and $_ -notmatch '^[A-Za-z]:|YYYY|…|\.\.\.' } | Sort-Object -Unique |
    Where-Object {
      $p = $_.TrimEnd('/')
      if (Test-Path -LiteralPath (Join-Path $Repo $p)) { return $false }
      if ($p.Contains('/')) { return Test-Path -LiteralPath (Join-Path $Repo ($p -split '/')[0]) }
      return ($p -match $FILE_EXT) -and -not $names.ContainsKey($p.ToLowerInvariant())
    }
  if ($dead) { Warn "CLAUDE.md'de bulunamayan yol: $(Head-List $dead)" }
}

function Test-Decisions([string[]]$files) {
  $md = Read-Text 'docs/KARARLAR.md'
  $others = $files | Where-Object { $_ -ine 'docs/KARARLAR.md' -and $_ -notlike '_arsiv/*' -and (Split-Path $_ -Leaf) -match '(?i)^(decisions?|kararlar|adr[-_]?\d*)\b.*\.md$' }
  if ($others) { Info "Başka karar kaynağı da var (tek kaynak olmalı): $(Head-List $others)" }
  if (-not $md) { return }
  $rows = (Strip-Comments $md) -split '\r?\n' | Where-Object { $_.Trim().StartsWith('|') }
  $header = $rows | Where-Object { $_ -match '(?i)\|\s*karar\s*\|' } | Select-Object -First 1
  if (-not $header) { return }
  $cols = ($header.Trim().Trim('|') -split '\|') | ForEach-Object { $_.Trim().ToLowerInvariant() }
  $statusIdx = [array]::IndexOf($cols, 'durum')
  if ($statusIdx -lt 0) { Block "KARARLAR: Durum sütunu yok; tüm satırlar geçerli sayılıyor (AKTİF/GEÇERSİZ ekle)"; return }
  $body = $rows | Where-Object { $_ -ne $header -and $_ -notmatch '^\|?[\s:|-]+\|?$' }
  $bad = $body | Where-Object {
    $c = ($_.Trim().Trim('|') -split '\|')
    $s = if ($statusIdx -lt $c.Count) { $c[$statusIdx].Trim() } else { '' }
    $s -notmatch '(?i)^(AKT[İI]F|GEÇERS[İI]Z|GECERSIZ)$'
  }
  if ($bad) { Block "KARARLAR: durumu AKTİF/GEÇERSİZ olmayan $(@($bad).Count) satır" }
}

function Test-DocStatus([string[]]$files) {
  $docs = $files | Where-Object { $_ -like 'docs/*.md' -and $_ -notmatch '(?i)/(DEVIR|KARARLAR|KANONIK|DERSLER|LISANSLAR)\.md$' }
  $docs = $docs | Where-Object { -not (($_ -split '/') -match $ARCHIVE_SEGMENT) }
  $missing = $docs | Where-Object {
    $t = Read-Text $_
    -not $t -or ($t.Substring(0, [Math]::Min(400, $t.Length)) -notmatch '<!--\s*durum:\s*(aktif|arşiv|arsiv)')
  }
  if (-not $missing) { return }
  $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  $labeled = @($missing) | Select-Object -First $LIST_LIMIT | ForEach-Object {
    $ct = Git log -1 --format=%ct -- $_
    if ($ct) { "$_ ($([int](($now - [long]$ct) / 86400))g)" } else { "$_ (commitsiz)" }
  }
  $extra = if (@($missing).Count -gt $LIST_LIMIT) { " … (+$(@($missing).Count - $LIST_LIMIT))" } else { '' }
  Warn "Durum başlığı (<!-- durum: aktif|arşiv -->) olmayan doküman: $($labeled -join ', ')$extra"
}

function Test-Canonical {
  $md = Read-Text 'docs/KANONIK.md'
  if (-not $md) { Info 'docs/KANONIK.md yok: logo/renk/şema gibi varlıkların tek geçerli yolu tanımsız'; return }
  $today = (Get-Date).Date
  foreach ($line in ((Strip-Comments $md) -split '\r?\n')) {
    $m = [regex]::Match($line, '^\s*[-*]\s*(\d{4}-\d{2}-\d{2})\s*\|\s*(.+)$')
    if (-not $m.Success) { continue }
    try { $left = ([datetime]::ParseExact($m.Groups[1].Value, 'yyyy-MM-dd', $null) - $today).Days }
    catch { Warn "KANONIK: tarih okunamadı: $($m.Groups[1].Value) $($m.Groups[2].Value)"; continue }
    if ($left -lt 0) { Warn "Süreli: $($m.Groups[1].Value) $($m.Groups[2].Value) — SÜRESİ GEÇTİ" }
    elseif ($left -le $EXPIRY_WARN_DAYS) { Warn "Süreli: $($m.Groups[1].Value) $($m.Groups[2].Value) — $left gün kaldı" }
  }
}

function Test-Devir {
  $md = Read-Text 'docs/DEVIR.md'
  if (-not $md) { Warn 'docs/DEVIR.md yok (hafiza.ps1 kur)'; return }
  $m = [regex]::Match($md, $DEVIR_META)
  if (-not $m.Success) { Warn 'DEVIR: başlık satırı yok (<!-- devir: tarih | yazan: … | commit: … -->)'; return }
  try { $age = ((Get-Date) - [datetime]::Parse($m.Groups[1].Value)).Days }
  catch { Warn "DEVIR: tarih okunamadı ($($m.Groups[1].Value))"; return }
  $commit = $m.Groups[3].Value
  $since = if ($commit -and $commit -ne '-') { Git rev-list --count "$commit..HEAD" } else { $null }
  if ($age -ge $STALE_DEVIR_DAYS -or ([int]$since -ge $STALE_DEVIR_COMMITS)) {
    Warn "DEVIR eski: $age gün$(if ($since) { ", $since commit" }) (yazan: $($m.Groups[2].Value)). İş bitince /devir."
  }
}

function Test-EnvExample {
  $vars = Git grep -h -o -I -E 'process\.env\.[A-Z][A-Z0-9_]+|import\.meta\.env\.[A-Z][A-Z0-9_]+|getenv\(.[A-Z][A-Z0-9_]+|environ\[.[A-Z][A-Z0-9_]+' -- . ':(exclude)_arsiv' |
    ForEach-Object { ($_ -split '[.(\[''"]')[-1] } | Where-Object { $_ -and $_ -notin $ENV_BUILTINS -and $_ -notmatch $ENV_BUILTIN_PREFIX } | Sort-Object -Unique
  if (-not $vars) { return }
  $example = Read-Text '.env.example'
  if (-not $example) { Info "Kod $(@($vars).Count) ortam değişkeni kullanıyor ama .env.example yok"; return }
  $keys = [regex]::Matches($example, '(?m)^\s*([A-Z][A-Z0-9_]*)\s*=') | ForEach-Object { $_.Groups[1].Value }
  $ignored = [regex]::Matches($example, $ENV_IGNORE_RE) | ForEach-Object { $_.Groups[1].Value -split '[\s,]+' } | Where-Object { $_ }
  $missing = $vars | Where-Object { $_ -notin $keys -and $_ -notin $ignored }
  if ($missing) { Warn ".env.example eksik anahtar: $(Head-List $missing) (bilerek dışarıdaysa: '# hafiza-yoksay: A B')" }
}

function Test-BigFiles {
  $big = Git ls-tree -r -l HEAD | ForEach-Object {
    $m = [regex]::Match($_, '^\S+\s+blob\s+\S+\s+(\d+)\t(.+)$')
    if ($m.Success -and [long]$m.Groups[1].Value -gt $BIG_FILE_BYTES) { "$($m.Groups[2].Value) ($([int]([long]$m.Groups[1].Value / 1MB))MB)" }
  }
  if ($big) { Info "Repoda büyük dosya (arşivse: git tag + sil): $(Head-List $big)" }
}

function Test-Graphify {
  if (-not (Get-Command graphify -ErrorAction SilentlyContinue)) { return }
  $common = Git rev-parse --git-common-dir
  if (-not [IO.Path]::IsPathRooted($common)) { $common = Join-Path $Repo $common }
  $hook = Join-Path $common 'hooks/post-commit'
  if (-not ((Test-Path -LiteralPath $hook) -and (Get-Content -LiteralPath $hook -Raw) -match 'graphify-hook-start')) { Info "graphify kancası yok: graphify hook install" }
  if (-not (Test-Path -LiteralPath (Join-Path $Repo 'graphify-out/graph.json'))) { Info "graphify grafiği yok: graphify update ."; return }
  Git check-ignore -q graphify-out | Out-Null
  if ($LASTEXITCODE -ne 0) { Info "graphify-out/ gitignore'da değil (mutlak yol + büyük dosya commit'e girer)" }
}

# Yalnız bildirir, silmez: kopuk kayıt git worktree prune ile, sahibi bakıp karar verince temizlenir.
function Test-Worktrees {
  $broken = @()
  $path = $null; $flag = $null
  foreach ($line in @(Git worktree list --porcelain) + '') {
    if ($line -match '^worktree (.+)$') { $path = $Matches[1]; $flag = $null }
    elseif ($line -match '^prunable') { $flag = 'prunable' }
    elseif ($line -eq '' -and $path) {
      if (-not $flag -and -not (Test-Path -LiteralPath $path)) { $flag = 'dizin yok' }
      if ($flag) { $broken += "$path ($flag)" }
      $path = $null
    }
  }
  if ($broken) { Warn "Kopuk git worktree: $(Head-List $broken) (bakıp git worktree prune)" }
}

function Test-AutoBlock([switch]$Staged) {
  # Eski Armada sürümleri oturum sonunda kullanıcı isteklerini DEVIR'e yazıyordu; bu blok commit'e girmemeli.
  if ($Staged) {
    if (-not (Git diff --cached --name-only -- 'docs/DEVIR.md')) { return }
    $md = (Git show ':docs/DEVIR.md') -join "`n"
  } else { $md = Read-Text 'docs/DEVIR.md' }
  if (-not $md -or $md -notmatch $AUTO_MARKER) { return }
  $m = "DEVIR otomatik oturum bloğu içeriyor (<!-- oto:başla --> … <!-- oto:bitti -->, kullanıcı istekleri). Bloğu sil; Armada artık .git/armada-devir-oto.md'ye yazar"
  if ($Staged) { Block $m } else { Warn $m }
}

function Invoke-Kapi {
  # Commit'e girecek olan index'tir; izlenmeyen dosyalar kapıyı ilgilendirmez.
  $files = @(Git ls-files -c)
  Test-Decisions $files
  Test-ArchiveDirs $files
  Test-AutoBlock -Staged
  # Ad kuralı yalnız bu commit'te eklenen/yeniden adlanan dosyaya: eski adlar kontrol uyarısıdır, tüm commit'leri kilitlemez.
  Test-TempNames @(Git -c core.quotepath=off diff --cached --name-only --diff-filter=AR)
  if ($script:block.Count -eq 0) { Write-Host "Hafıza kapısı: temiz"; return }
  Write-Host "Hafıza kapısı commit'i durdurdu ($Repo):" -ForegroundColor Red
  $script:block | ForEach-Object { Write-Host "  [ENGEL] $_" -ForegroundColor Red }
  Write-Host "Düzelt: /temizlik (adı yanıltıcı ama bilerek aktifse: KANONIK '## İstisna'). Bilerek geçmek için: git commit --no-verify"
  exit 1
}

function Invoke-Kontrol {
  if (-not (Git rev-parse --show-toplevel)) { throw "$Repo bir git deposu değil." }
  if ($Kapi) { Invoke-Kapi; return }
  $files = @(Git ls-files -co --exclude-standard)
  Test-Devir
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
  Write-Host "Hafıza kontrolü: $Repo"
  $script:warn | ForEach-Object { Write-Host "  [UYARI] $_" -ForegroundColor Yellow }
  $script:info | ForEach-Object { Write-Host "  [bilgi] $_" -ForegroundColor DarkGray }
  Write-Host "Özet: $($script:warn.Count) uyarı, $($script:info.Count) bilgi"
  if ($Strict -and $script:warn.Count -gt 0) { exit 1 }
}

switch ($Komut) {
  'kur' { Invoke-Kur }
  'kontrol' { Invoke-Kontrol }
}
