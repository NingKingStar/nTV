$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Join-Path $PSScriptRoot 'app')
$env:USERNAME = $env:NTV_SITE_OWNER
foreach ($name in 'NTV_SITE_OWNER','PASSWORD','REDIS_URL','CRON_PASSWORD','HOME_HERO_DIR','HOME_HERO_PUBLIC_ORIGIN','DESKTOP_GUEST_SOURCE_KEYS') {
    if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($name))) { throw "Missing $name" }
}
if ($env:CRON_PASSWORD -notmatch '^[a-zA-Z0-9_-]{24,}$') { throw 'Use a long URL-safe cron secret' }
if (![IO.Path]::IsPathRooted($env:HOME_HERO_DIR)) { throw 'Use a persistent absolute hero directory' }
$origin = [uri]$env:HOME_HERO_PUBLIC_ORIGIN
if ($origin.Scheme -ne 'https' -or $origin.UserInfo -or $origin.PathAndQuery -ne '/' -or $origin.Fragment) { throw 'Expected an HTTPS origin' }
$env:NODE_ENV = 'production'
$env:NEXT_PUBLIC_STORAGE_TYPE = 'redis'
$env:NEXT_TELEMETRY_DISABLED = '1'
$env:HOSTNAME = '127.0.0.1'
$env:NTV_BIND_ADDRESS = '127.0.0.1'
$env:PORT = '18475'
$env:HOME_HERO_CC0_CATALOG = '0'
$env:WATCH_ROOM_SERVER_TYPE = 'internal'
$env:WATCH_ROOM_ENABLED = if ($env:NTV_PRIVATE_ROOMS -eq 'true') { 'true' } else { 'false' }
if (!(Test-Path -LiteralPath '.next\BUILD_ID')) { throw 'Missing Next production build' }
& node.exe start.js
exit $LASTEXITCODE
