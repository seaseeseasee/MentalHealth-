# Use a protected [client] option file. With -Container the absolute path is inside the DB container.
param(
    [Parameter(Mandatory=$true)][string]$Destination,
    [Parameter(Mandatory=$true)][string]$DefaultsFile,
    [Parameter(Mandatory=$true)][ValidatePattern('^[A-Za-z0-9_]+$')][string]$Database,
    [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9_.-]*$')][string]$Container
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Destination -PathType Container)) {
    throw 'Create a restricted backup directory first.'
}
$target = Join-Path (Resolve-Path -LiteralPath $Destination).Path "mindease-$(Get-Date -Format 'yyyyMMdd-HHmmss')-$([guid]::NewGuid()).bak"
$partial = "$target.partial"
$options = @('--single-transaction', '--quick', '--skip-add-drop-table', '--default-character-set=utf8mb4', '--hex-blob')
if ($Container) {
    if ($DefaultsFile -notmatch '^/[A-Za-z0-9_./-]+$') { throw 'Use an absolute container path without spaces.' }
    # Copy bytes directly. PowerShell 5 redirection would transcode the dump.
    $process = New-Object System.Diagnostics.Process
    $process.StartInfo.FileName = (Get-Command docker -CommandType Application | Select-Object -First 1).Path
    $process.StartInfo.Arguments = "exec $Container mariadb-dump --defaults-file=$DefaultsFile $options $Database"
    $process.StartInfo.UseShellExecute = $false
    $process.StartInfo.CreateNoWindow = $true
    $process.StartInfo.RedirectStandardOutput = $true
    $output = [IO.File]::Open($partial, 'CreateNew', 'Write', 'None')
    try {
        [void]$process.Start()
        $process.StandardOutput.BaseStream.CopyTo($output)
        $process.WaitForExit()
        $status = $process.ExitCode
    } finally {
        $output.Dispose()
        $process.Dispose()
    }
} else {
    $config = (Resolve-Path -LiteralPath $DefaultsFile).Path
    & mariadb-dump "--defaults-file=$config" @options "--result-file=$partial" $Database
    $status = $LASTEXITCODE
}
if ($status -ne 0 -or (Get-Item -LiteralPath $partial).Length -eq 0) {
    throw 'Dump failed. Do not restore the partial file.'
}
$hash = (Get-FileHash -LiteralPath $partial -Algorithm SHA256).Hash
Move-Item -LiteralPath $partial -Destination $target
Set-Content -LiteralPath "$target.sha256" -Value $hash -Encoding Ascii
Write-Output $target
