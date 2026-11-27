$ErrorActionPreference = "Stop"

$pgBin = "C:\Program Files\PostgreSQL\16\bin"
if (-not (Test-Path $pgBin)) {
  $pgBin = "C:\Users\Admin\AppData\Local\Programs\PostgreSQL\16\bin"
}

$projectRoot = Split-Path -Parent $PSScriptRoot
$dataDir = Join-Path $projectRoot ".pgdata"

if (Test-Path $dataDir) {
  & "$pgBin\pg_ctl.exe" -D $dataDir stop -m fast
} else {
  Write-Host "No .pgdata directory found."
}
