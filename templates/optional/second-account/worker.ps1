# Runs work headless on the account the terminal `claude` is signed in to. Usage: SKILL.md
param(
    [string] $Spec,                       # brief file (UTF-8); required unless -Check
    [string] $Repo = (Get-Location).Path,
    [string] $Out,                        # the result text goes here
    [string] $Model = 'opus',
    [string] $Effort = 'medium',
    [string] $Worktree,                   # allows writing; name = .claude/worktrees/<name>
    [string] $Resume,                     # session id of the earlier work
    [switch] $Check                       # only check the account, spends no quota
)
$ErrorActionPreference = 'Stop'
$OutputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

# The desktop session's variables would make the CLI use its account; they are put back at the end.
$own = $env:CLAUDE_CODE_ORGANIZATION_UUID
# CONFIG_DIR stays: the login lives there.
$saved = @(Get-ChildItem Env: | Where-Object Name -match '^(CLAUDE(?!_CONFIG_DIR$)|ANTHROPIC)')
$paths = $ExecutionContext.SessionState.Path
if ($Spec) { $Spec = $paths.GetUnresolvedProviderPathFromPSPath($Spec) }
if ($Out) { $Out = $paths.GetUnresolvedProviderPathFromPSPath($Out) }
Push-Location -LiteralPath $Repo
try {
    $saved | ForEach-Object { Remove-Item "Env:$($_.Name)" }
    $auth = claude auth status | ConvertFrom-Json
    if (-not $own) { throw 'This session does not name its account (not the desktop app?). Nothing started.' }
    if (-not $auth.loggedIn -or -not $auth.orgId) { throw 'The terminal claude is signed out. Nothing started.' }
    if ($auth.orgId -eq $own) { throw 'The terminal claude is on the same account as this session. Nothing started.' }
    if ($Check) { "second account: $($auth.subscriptionType)"; return }
    if (-not $Spec -or -not $Out) { throw '-Spec and -Out are required.' }

    $cli = @('-p', '--model', $Model, '--effort', $Effort, '--output-format', 'json')
    if ($Resume) { $cli += '--resume', $Resume }
    if ($Worktree) {
        $cli += '--worktree', $Worktree, '--permission-mode', 'acceptEdits',
                '--allowedTools', 'Read,Grep,Glob,Edit,Write,Bash,PowerShell',
                '--disallowedTools', 'Bash(git push:*),PowerShell(git push:*),Bash(gh:*),PowerShell(gh:*)'
    } else {
        $cli += '--tools', 'Read,Grep,Glob'
    }
    $raw = Get-Content -LiteralPath $Spec -Raw -Encoding utf8 | claude @cli
    $code = $LASTEXITCODE
    try { $r = @($raw | ConvertFrom-Json)[-1] } catch { throw "claude returned no JSON (exit $code): $raw" }
    Set-Content -LiteralPath $Out -Value $r.result -Encoding utf8
    "session: $($r.session_id) | error: $($r.is_error) | time: $([math]::Round($r.duration_ms / 1000)) s | report: $Out"
    if ($r.is_error -or $code) { exit 1 }
} finally {
    Pop-Location
    $saved | ForEach-Object { Set-Item "Env:$($_.Name)" $_.Value }
}
