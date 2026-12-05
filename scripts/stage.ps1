# Prepares build-stage\ for electron-builder: a production copy of the Laravel app plus a PHP runtime.
param(
    [string]$PhpDir = ''
)

$ErrorActionPreference = 'Stop'

# Locate the newest PHP 8.4+ under Laragon unless -PhpDir was given (same search as validate.ps1).
if (-not $PhpDir -or -not (Test-Path (Join-Path $PhpDir 'php.exe'))) {
    $found = Get-ChildItem 'C:\laragon\bin\php\php-8.[4-9]*\php.exe' -ErrorAction SilentlyContinue |
        Sort-Object { [version]($_.Directory.Name -replace '^php-(\d+\.\d+\.\d+).*', '$1') } -Descending |
        Select-Object -First 1
    if (-not $found) { throw 'PHP 8.4+ not found under C:\laragon\bin\php. Pass -PhpDir <folder containing php.exe>.' }
    $PhpDir = $found.Directory.FullName
}
Write-Host "Using PHP from $PhpDir"
$root = Split-Path $PSScriptRoot -Parent
$stage = Join-Path $root 'build-stage'
$app = Join-Path $stage 'laravel'
$php = Join-Path $stage 'php'

# Build the Vue/Inertia assets first (public/build). Node is needed on the build machine only.
Push-Location $root
& npm ci
if ($LASTEXITCODE -ne 0) { Pop-Location; throw 'npm ci failed' }
& npm run build
if ($LASTEXITCODE -ne 0) { Pop-Location; throw 'npm run build failed' }
if (-not (Test-Path (Join-Path $root 'public\build\manifest.json'))) { Pop-Location; throw 'public\build\manifest.json was not generated' }
Pop-Location

if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force $app, $php | Out-Null

# Laravel app (no dev tooling, no local data, no secrets)
robocopy $root $app /E /NFL /NDL /NJH /NJS /NP `
    /XD node_modules php dist build-stage .git tests desktop-data .team .claude `
        (Join-Path $root 'build') (Join-Path $root 'resources\branding') (Join-Path $root 'public\hot') `
        (Join-Path $root 'storage\desktop') (Join-Path $root 'storage\logs') (Join-Path $root 'sdk\x86') `
        (Join-Path $root 'vendor') `
    /XF .env database.sqlite *.pdf README-DESKTOP.md package-lock.json .mcp.json boost.json | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE)" }

# desktop\php.ini lives in the app (excluded 'desktop-data' only matches nothing); make sure it is present
New-Item -ItemType Directory -Force (Join-Path $app 'desktop') | Out-Null
Copy-Item (Join-Path $root 'desktop\php.ini') (Join-Path $app 'desktop\php.ini') -Force

# Empty storage skeleton and a writable-by-nobody-needed bootstrap/cache
foreach ($d in 'storage\logs', 'storage\framework\views', 'storage\framework\cache', 'storage\framework\sessions', 'bootstrap\cache') {
    New-Item -ItemType Directory -Force (Join-Path $app $d) | Out-Null
}

# Production dependencies only
Push-Location $app
# Manifests copied from the dev tree list dev-only providers (Pail, Collision...); rebuild them below.
Remove-Item (Join-Path $app 'bootstrap\cache\*.php') -Force -ErrorAction SilentlyContinue
& composer install --no-dev --optimize-autoloader --no-interaction --no-scripts
if ($LASTEXITCODE -ne 0) { throw 'composer install failed' }

# Pre-build Laravel's package/service manifests: the install folder is read-only for normal users.
$env:APP_KEY = 'base64:' + [Convert]::ToBase64String((1..32 | ForEach-Object { [byte](Get-Random -Max 256) }))
$env:DB_CONNECTION = 'sqlite'; $env:DB_DATABASE = ':memory:'; $env:SESSION_DRIVER = 'array'; $env:CACHE_STORE = 'array'
& (Join-Path $PhpDir 'php.exe') -c (Join-Path $app 'desktop\php.ini') -d "extension_dir=$PhpDir\ext" artisan package:discover
if ($LASTEXITCODE -ne 0) { throw 'package:discover failed' }
foreach ($f in 'packages.php', 'services.php') {
    if (-not (Test-Path (Join-Path $app "bootstrap\cache\$f"))) { throw "bootstrap\cache\$f was not generated" }
}
Remove-Item Env:APP_KEY, Env:DB_CONNECTION, Env:DB_DATABASE, Env:SESSION_DRIVER, Env:CACHE_STORE
Pop-Location

# PHP runtime (skip debug/dev bits)
robocopy $PhpDir $php /E /NFL /NDL /NJH /NJS /NP /XD devel extras /XF *.pdb php-cgi.exe phpdbg.exe php-win.exe | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy php failed ($LASTEXITCODE)" }

'{0:N0} MB staged' -f ((Get-ChildItem $stage -Recurse -File | Measure-Object Length -Sum).Sum / 1MB)
