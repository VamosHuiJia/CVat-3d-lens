param(
    [string]$Distribution = 'Ubuntu',
    [string]$CvatDirectory = '/home/huy/cvat-2.84.0-sam3',
    [string]$DataDirectory = 'D:\AI_VinUni\AI_Lab\K5-L2-DAY24-NguyenGiaHuy-CuboidChain\Data-VF',
    [switch]$Remove
)
$ErrorActionPreference = 'Stop'
$installer = Join-Path $PSScriptRoot 'install.sh'
$linuxInstaller = (& wsl -d $Distribution --exec wslpath -a -u $installer).Trim()
if ($LASTEXITCODE -ne 0) { throw 'Could not resolve the installer path in WSL.' }
$action = if ($Remove) { 'remove' } else { 'install' }
$linuxDataDirectory = if ($Remove) { '/unused' } else { (& wsl -d $Distribution --exec wslpath -a -u $DataDirectory).Trim() }
if (-not $Remove -and $LASTEXITCODE -ne 0) { throw 'Could not resolve the VF data directory in WSL.' }
& wsl -d $Distribution --exec bash $linuxInstaller $CvatDirectory $action $linuxDataDirectory
if ($LASTEXITCODE -ne 0) { throw "CVAT viewer tools $action failed." }
