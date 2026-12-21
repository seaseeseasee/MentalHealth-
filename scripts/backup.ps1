# Copies a consistent snapshot of the MindEase database out of Docker. Safe while the site is running.
#   powershell -File scripts\backup.ps1 -Destination D:\mindease-backup
# The files contain health data: keep them on an encrypted disk with restricted access.
# Nothing is ever deleted from the destination; remove old copies according to your retention policy.
param(
    [Parameter(Mandatory = $true)][string]$Destination,
    [string]$Project = 'mindease'
)

$ErrorActionPreference = 'Continue' # docker writes progress to stderr; exit codes are checked instead
Set-Location (Split-Path -Parent $PSScriptRoot)

$name = "mindease-$(Get-Date -Format 'yyyyMMdd-HHmmss').bak"
$target = Join-Path $Destination $name
if (-not (Test-Path -LiteralPath $Destination)) {
    New-Item -ItemType Directory -Path $Destination -ErrorAction Stop | Out-Null
}

docker compose -p $Project exec -T api node --disable-warning=ExperimentalWarning src/migrate.ts backup "/data/$name"
if ($LASTEXITCODE -ne 0) { Write-Error 'Backup inside the container failed'; exit 1 }

docker compose -p $Project cp "api:/data/$name" $target
$copied = ($LASTEXITCODE -eq 0) -and (Test-Path -LiteralPath $target) -and ((Get-Item -LiteralPath $target).Length -gt 0)

# The temporary copy is removed only after it has safely arrived, so a failed copy loses nothing.
if (-not $copied) { Write-Error "Copy failed; the snapshot is still in the container at /data/$name"; exit 1 }
docker compose -p $Project exec -T api rm "/data/$name"
Write-Output "Backup written to $target"
