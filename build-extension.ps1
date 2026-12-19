$ErrorActionPreference = 'Stop'
$extensionDirectory = Join-Path $PSScriptRoot 'extension'
foreach ($asset in @('projection-config.js', 'contrast.js', 'camera-indicator.js')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $asset) -Destination (Join-Path $extensionDirectory $asset) -Force
}
$archivePath = Join-Path $PSScriptRoot 'cvat-3d-tools-extension.zip'
Compress-Archive -Path (Join-Path $extensionDirectory '*') -DestinationPath $archivePath -Force
Write-Output "Extension folder: $extensionDirectory"
Write-Output "ZIP: $archivePath"
