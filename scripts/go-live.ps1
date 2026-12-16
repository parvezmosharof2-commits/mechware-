<#
  MECHWARE - temporary PUBLIC link to the website running on this PC (Cloudflare quick tunnel, no account).

  Start:   powershell -ExecutionPolicy Bypass -File "F:\CHAT GPT\WEBSIDE\MECHWARE\scripts\go-live.ps1"
  Stop:    Ctrl+C in that window   (or: ... go-live.ps1 -Stop)

  What it does:
    1. Docker database services up (postgres, redis, meilisearch, mailpit)
    2. API on :5000 if it is not already running
    3. Cloudflare link -> public gate (:3100) -> website (:3000)
       The gate lets the internet reach ONLY the website and read-only public data (photos, videos, catalog).
       Sign-in, admin, orders and the console are NOT reachable from the link.
    4. Website settings (.env.local) point picture/video links at the public link, website restarted
    5. Prints the link and copies it
  On stop: link and gate closed, .env.local restored, the website restarted for this PC only.
  The link changes every time. It works only while this PC and this window stay on.
#>
param([switch]$Stop)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Web = Join-Path $Root 'frontend\apps\web'
$EnvFile = Join-Path $Web '.env.local'
$Gate = Join-Path $PSScriptRoot 'public-preview\gate.mjs'
$State = Join-Path $env:TEMP 'mechware-go-live.json'
$BlockStart = '# >>> go-live (temporary public link; removed on stop)'
$BlockEnd = '# <<< go-live'

function Say([string]$t, [string]$c = 'Gray') { Write-Host "  $t" -ForegroundColor $c }

function Test-Port([int]$port) {
  return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

# Native tools go through cmd: in Windows PowerShell 5.1 their stderr output would otherwise stop the script.
function Invoke-Quiet([string]$command) {
  & cmd.exe /c "$command >nul 2>&1"
  return $LASTEXITCODE
}

function Stop-Port([int]$port) {
  Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { $null = Invoke-Quiet "taskkill /PID $($_.OwningProcess) /T /F" }
}

function Stop-Tree($procId) {
  if ($procId) { $null = Invoke-Quiet "taskkill /PID $procId /T /F" }
}

function Read-EnvText {
  if (Test-Path $EnvFile) { return [IO.File]::ReadAllText($EnvFile) } else { return '' }
}

function Write-EnvText([string]$text) {
  # UTF-8 without BOM: a BOM would break the first setting for Next.js
  [IO.File]::WriteAllText($EnvFile, $text, (New-Object Text.UTF8Encoding($false)))
}

function Remove-EnvBlock {
  $t = Read-EnvText
  $pattern = '(?s)\r?\n?' + [regex]::Escape($BlockStart) + '.*?' + [regex]::Escape($BlockEnd) + '\r?\n?'
  $t = [regex]::Replace($t, $pattern, "`r`n")
  # an older hand-made preview block
  $t = [regex]::Replace($t, '(?m)^# TEMPORARY public preview.*\r?\n', '')
  $t = [regex]::Replace($t, '(?m)^NEXT_PUBLIC_API_BASE_URL=https://[a-z0-9-]+\.trycloudflare\.com\r?\n?', '')
  $t = [regex]::Replace($t, '(?m)^API_INTERNAL_BASE_URL=http://localhost:5000\r?\n?', '')
  Write-EnvText ($t.TrimEnd() + "`r`n")
}

function Start-WebDev {
  Stop-Port 3000
  $p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'pnpm exec next dev -p 3000' -WorkingDirectory $Web -WindowStyle Minimized -PassThru
  return $p.Id
}

function Wait-Url([string]$url, [int]$seconds) {
  $until = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $until) {
    try {
      $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 60
      if ($r.StatusCode -eq 200) { return $true }
    } catch { }
    Start-Sleep -Seconds 3
  }
  return $false
}

function Stop-Live {
  Write-Host ''
  Say 'Stopping the public link ...' 'Yellow'
  if (Test-Path $State) {
    $s = Get-Content $State -Raw | ConvertFrom-Json
    Stop-Tree $s.cloudflared
    Stop-Tree $s.gate
    Remove-Item $State -Force
  }
  Stop-Port 3100
  Remove-EnvBlock
  $null = Start-WebDev
  Say 'Link closed. Website settings restored; the website runs again for this PC only (http://localhost:3000).' 'Green'
}

if ($Stop) { Stop-Live; exit 0 }

Write-Host ''
Say 'MECHWARE - going live (temporary public link)' 'Cyan'

# Already live (another window runs this script)? Show that link instead of starting a second one.
if (Test-Path $State) {
  $s = Get-Content $State -Raw | ConvertFrom-Json
  $running = $s.cloudflared -and (Get-Process -Id $s.cloudflared -ErrorAction SilentlyContinue)
  if ($running -and -not $s.link) {
    # started by an older version of this script: the link is in its log
    $m = Get-ChildItem $env:TEMP -Filter 'mechware-go-live-cloudflared*.log' | Sort-Object LastWriteTime -Descending |
      ForEach-Object { Select-String -Path $_.FullName -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' } | Select-Object -First 1
    if ($m) { $s | Add-Member -NotePropertyName link -NotePropertyValue $m.Matches[0].Value -Force }
  }
  if ($running -and $s.link) {
    Say 'Already live (started in another window). The link:' 'Green'
    Write-Host ''
    Write-Host "      $($s.link)/company-profile" -ForegroundColor White
    Write-Host "      $($s.link)/bn/company-profile   (Bangla)" -ForegroundColor White
    Write-Host ''
    Set-Clipboard -Value "$($s.link)/company-profile"
    Say 'Copied. To stop it: Ctrl+C in that window, or run this script with -Stop.' 'Yellow'
    exit 0
  }
  if ($running) { Say 'A link from an earlier start is still running. Stop it first:  go-live.ps1 -Stop' 'Red'; exit 1 }
  Remove-Item $State -Force
}
# a fresh log per start: a cloudflared from an earlier start may still hold the old one
$CfLog = Join-Path $env:TEMP ("mechware-go-live-cloudflared-{0:yyyyMMdd-HHmmss}.log" -f (Get-Date))

# --- 0. tools -----------------------------------------------------------------------------------------
$Cloudflared = @("${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe", "$env:ProgramFiles\cloudflared\cloudflared.exe") |
  Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $Cloudflared) { $c = Get-Command cloudflared -ErrorAction SilentlyContinue; if ($c) { $Cloudflared = $c.Source } }
if (-not $Cloudflared) { Say 'cloudflared is not installed. Install it once:  winget install Cloudflare.cloudflared' 'Red'; exit 1 }
foreach ($tool in 'node', 'pnpm', 'dotnet', 'docker') {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { Say "$tool is not installed or not on PATH." 'Red'; exit 1 }
}

# --- 1. database services -----------------------------------------------------------------------------
Say '1/5 Docker services (database) ...'
if ((Invoke-Quiet 'docker info') -ne 0) { Say 'Docker Desktop is not running. Start Docker Desktop, wait until it is ready, then run this again.' 'Red'; exit 1 }
$compose = Join-Path $Root 'infra\docker\docker-compose.yml'
if ((Invoke-Quiet "docker compose -f `"$compose`" up -d postgres redis meilisearch mailpit") -ne 0) { Say 'docker compose could not start the database services.' 'Red'; exit 1 }

# --- 2. API -------------------------------------------------------------------------------------------
Say '2/5 API on :5000 ...'
if (-not (Test-Port 5000)) {
  Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'dotnet run --project src/Mechware.Api --launch-profile http' `
    -WorkingDirectory (Join-Path $Root 'backend') -WindowStyle Minimized | Out-Null
  if (-not (Wait-Url 'http://127.0.0.1:5000/api/v1/storefront/company-profile/clients' 240)) {
    Say 'The API did not start within 4 minutes (see its minimized window).' 'Red'; exit 1
  }
}

# --- 3. gate + Cloudflare link --------------------------------------------------------------------------
Say '3/5 Public gate and Cloudflare link ...'
Stop-Port 3100
$gateProc = Start-Process -FilePath 'node' -ArgumentList "`"$Gate`"" -WindowStyle Hidden -PassThru
$cfProc = Start-Process -FilePath $Cloudflared -ArgumentList 'tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:3100' `
  -RedirectStandardError $CfLog -RedirectStandardOutput "$CfLog.out" -WindowStyle Hidden -PassThru
@{ gate = $gateProc.Id; cloudflared = $cfProc.Id } | ConvertTo-Json | Set-Content -Path $State -Encoding ascii

$Link = $null
$until = (Get-Date).AddSeconds(60)
while (-not $Link -and (Get-Date) -lt $until) {
  Start-Sleep -Seconds 2
  if (Test-Path $CfLog) {
    $m = Select-String -Path $CfLog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1
    if ($m) { $Link = $m.Matches[0].Value }
  }
}
if (-not $Link) { Say 'Cloudflare gave no link within 60 s. Check the internet connection and try again.' 'Red'; Stop-Live; exit 1 }
@{ gate = $gateProc.Id; cloudflared = $cfProc.Id; link = $Link } | ConvertTo-Json | Set-Content -Path $State -Encoding ascii

try {
  # --- 4. website settings + restart ---------------------------------------------------------------------
  Say '4/5 Website settings and restart ...'
  Remove-EnvBlock
  $t = (Read-EnvText).TrimEnd() + "`r`n`r`n$BlockStart`r`nNEXT_PUBLIC_API_BASE_URL=$Link`r`nAPI_INTERNAL_BASE_URL=http://localhost:5000`r`n$BlockEnd`r`n"
  Write-EnvText $t
  $null = Start-WebDev

  # --- 5. wait until the public page answers ----------------------------------------------------------------
  Say '5/5 Waiting for the page (first time can take 1-2 minutes) ...'
  if (-not (Wait-Url 'http://127.0.0.1:3100/company-profile' 300)) { Say 'The website did not start in 5 minutes.' 'Red'; throw 'not ready' }
  if (-not (Wait-Url "$Link/company-profile" 90)) {
    # The DNS server of this PC (router / internet provider) often remembers "no such name" for a brand-new link for a
    # while; Cloudflare's own DNS knows it at once. The page answering locally plus the name at 1.1.1.1 is then enough.
    $known = $false
    try { $known = [bool](Resolve-DnsName ([Uri]$Link).Host -Server 1.1.1.1 -ErrorAction Stop) } catch { }
    if (-not $known) { Say 'The page did not answer through the link.' 'Red'; throw 'not ready' }
    Say 'This PC cannot open the new link yet (its DNS is slow); phones and other computers can. This PC can in a few minutes.' 'Yellow'
  }

  Set-Clipboard -Value "$Link/company-profile"
  Write-Host ''
  Say 'LIVE. Link (copied):' 'Green'
  Write-Host ''
  Write-Host "      $Link/company-profile" -ForegroundColor White
  Write-Host "      $Link/bn/company-profile   (Bangla)" -ForegroundColor White
  Write-Host ''
  Say 'Works while this PC and this window stay on. Ctrl+C = stop and restore.' 'Yellow'
  Say 'While live, sign-in on http://localhost:3000 does not work (the console on :3001 does).' 'Yellow'

  while ($true) {
    Start-Sleep -Seconds 5
    if ($cfProc.HasExited) { Say 'The Cloudflare link ended.' 'Red'; break }
  }
}
finally {
  Stop-Live
}
