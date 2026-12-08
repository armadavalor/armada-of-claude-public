# Weekly pace statusline. Reads Claude Code statusline JSON from stdin,
# chains caveman statusline only if the plugin is enabled, appends 7d/5h/ctx pace info.
# Pace = % of the 7-day window already elapsed. used > pace => burning too fast.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Esc = [char]27
$Json = [Console]::In.ReadToEnd()
$ClaudeDir = if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { Join-Path $HOME ".claude" }

$CaveOn = $false
try { $CaveOn = [bool]((Get-Content -Raw (Join-Path $ClaudeDir "settings.json") | ConvertFrom-Json).enabledPlugins."caveman@caveman") } catch {}
$Cave = if (-not $CaveOn) { $null } else { Get-ChildItem -Path (Join-Path $ClaudeDir "plugins/cache/caveman/caveman/*/src/hooks/caveman-statusline.ps1") -ErrorAction SilentlyContinue | Select-Object -First 1 }
if ($Cave) { try { & $Cave.FullName } catch {} }

try { $D = $Json | ConvertFrom-Json } catch { exit 0 }
if (-not $D) { exit 0 }

function Color([double]$Delta) {
    if ($Delta -gt 10) { return "${Esc}[38;5;196m" }   # red: brake
    if ($Delta -gt 0)  { return "${Esc}[38;5;214m" }   # yellow: slightly ahead
    return "${Esc}[38;5;114m"                          # green: on/under pace
}

$Out = ""
$Sd = $D.rate_limits.seven_day
if ($Sd -and $null -ne $Sd.used_percentage) {
    $Used = [math]::Round([double]$Sd.used_percentage)
    $Txt = " 7d:$Used%"
    if ($Sd.resets_at) {
        $Reset = [DateTimeOffset]::FromUnixTimeSeconds([long]$Sd.resets_at)
        $RemainH = ($Reset - [DateTimeOffset]::UtcNow).TotalHours
        if ($RemainH -lt 0) { $RemainH = 0 }
        # Tempo tabani 1/7 (bir gunluk pay): haftanin ilk saatlerinde yapay FREN olmasin.
        # Dort kopya: es tut - kit/mods/kovan/hooks/kovanLib.ts (tempoPct), kit/mods/armada/hooks/habits.ts (weeklyTempo), kit/mods/cache-tax/hooks/cacheTaxLib.ts (tempoPct).
        # Dordu de tempo dugmesine uyar: <config>/armada/tempo-kapali varsa tempo/FREN yok.
        $Frac = 1 - ($RemainH / 168.0)
        if ($Frac -lt (1 / 7.0)) { $Frac = 1 / 7.0 }; if ($Frac -gt 1) { $Frac = 1 }
        $Pace = [math]::Round($Frac * 100)
        $Delta = $Used - $Pace
        $Sign = if ($Delta -ge 0) { "+" } else { "" }
        $Days = [math]::Floor($RemainH / 24); $Hrs = [math]::Floor($RemainH % 24)
        if (Test-Path -LiteralPath (Join-Path $ClaudeDir "armada/tempo-kapali")) {
            $Out += " 7d:$Used% reset:${Days}g${Hrs}s tempo:kapal$([char]0x131)"  # BOM yok: PS 5.1 icin ı kodla yazili
        } else {
            $Txt = " 7d:$Used% tempo:$Pace% ($Sign$Delta) reset:${Days}g${Hrs}s"
            if ($Delta -gt 10) { $Txt += " FREN" }
            $Out += (Color $Delta) + $Txt + "${Esc}[0m"
        }
    } else { $Out += $Txt }
}
$Fh = $D.rate_limits.five_hour
if ($Fh -and $null -ne $Fh.used_percentage) {
    $U5 = [math]::Round([double]$Fh.used_percentage)
    $C5 = if ($U5 -ge 80) { "${Esc}[38;5;196m" } elseif ($U5 -ge 50) { "${Esc}[38;5;214m" } else { "${Esc}[38;5;245m" }
    $T5 = "5h:$U5%"
    if ($U5 -ge 50 -and $Fh.resets_at) {
        $Left5 = [DateTimeOffset]::FromUnixTimeSeconds([long]$Fh.resets_at) - [DateTimeOffset]::UtcNow
        if ($Left5.TotalMinutes -gt 0) { $T5 += " ({0}s{1:00}dk)" -f [math]::Floor($Left5.TotalHours), $Left5.Minutes }
    }
    $Out += " $C5" + $T5 + "${Esc}[0m"
}
$Cw = $D.context_window
if ($Cw -and $null -ne $Cw.used_percentage) {
    $Uc = [math]::Round([double]$Cw.used_percentage)
    $Cc = if ($Uc -ge 80) { "${Esc}[38;5;196m" } elseif ($Uc -ge 70) { "${Esc}[38;5;214m" } else { "${Esc}[38;5;245m" }
    $Out += " $Cc" + "ctx:$Uc%" + "${Esc}[0m"
}
if ($D.model.display_name) { $Out += " ${Esc}[38;5;245m" + $D.model.display_name + "${Esc}[0m" }
[Console]::Write($Out)
