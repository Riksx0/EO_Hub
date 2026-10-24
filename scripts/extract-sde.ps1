# Descarga y extrae los archivos del SDE que usa `scripts/build-catalog.mjs`.
#
#   powershell -ExecutionPolicy Bypass -File scripts/extract-sde.ps1
#
# Deja tools/sde/{types,groups,categories,marketGroups}.jsonl (ignorado por git).
# No usa Expand-Archive para no descomprimir los ~800 MB completos.

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Split-Path -Parent $PSScriptRoot
$sdeDir = Join-Path $root 'tools\sde'
New-Item -ItemType Directory -Force -Path $sdeDir | Out-Null

$ua = 'EOHub-build/0.1 (+https://github.com/riksx)'
$latestUrl = 'https://developers.eveonline.com/static-data/tranquility/latest.jsonl'

Write-Host 'Consultando la última build del SDE...'
$latest = (Invoke-WebRequest -UseBasicParsing -Uri $latestUrl -Headers @{ 'User-Agent' = $ua }).Content
$info = ($latest -split "`n" | Where-Object { $_ -match '"sde"' } | Select-Object -First 1) | ConvertFrom-Json
$build = $info.buildNumber
$release = $info.releaseDate
Write-Host "SDE build $build ($release)"

$zip = Join-Path $sdeDir "sde-$build.zip"
if (-not (Test-Path $zip)) {
    $url = "https://developers.eveonline.com/static-data/tranquility/eve-online-static-data-$build-jsonl.zip"
    Write-Host "Descargando $url"
    curl.exe -sS -L -A $ua -o $zip $url
} else {
    Write-Host "Ya existe $zip"
}

$archive = [System.IO.Compression.ZipFile]::OpenRead($zip)
try {
    foreach ($name in @('types.jsonl', 'groups.jsonl', 'categories.jsonl', 'marketGroups.jsonl')) {
        $entry = $archive.Entries | Where-Object { $_.Name -eq $name } | Select-Object -First 1
        if (-not $entry) { throw "El zip no contiene $name" }
        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $sdeDir $name), $true)
        Write-Host ("  {0} -> {1:N1} MB" -f $name, ($entry.Length / 1MB))
    }
} finally {
    $archive.Dispose()
}

Write-Host ''
Write-Host "Listo. Ahora: node scripts/build-catalog.mjs --build $build --release $release"
