$ErrorActionPreference = "Stop"

$pgBin = "C:\Program Files\PostgreSQL\16\bin"
if (-not (Test-Path $pgBin)) {
  $pgBin = "C:\Users\Admin\AppData\Local\Programs\PostgreSQL\16\bin"
}
if (-not (Test-Path "$pgBin\initdb.exe")) {
  throw "PostgreSQL 16 binaries not found at $pgBin"
}

$projectRoot = Split-Path -Parent $PSScriptRoot
$dataDir = Join-Path $projectRoot ".pgdata"
$logFile = Join-Path $dataDir "postgres.log"

if (-not (Test-Path $dataDir)) {
  Write-Host "Initializing PostgreSQL 16 cluster at $dataDir..."
  & "$pgBin\initdb.exe" -D $dataDir -U postgres --auth=trust -E UTF8
  if ($LASTEXITCODE -ne 0) { throw "initdb failed with exit code $LASTEXITCODE" }
}

$statusOutput = & "$pgBin\pg_ctl.exe" -D $dataDir status 2>&1
if ($LASTEXITCODE -ne 0) {
  Write-Host "Starting PostgreSQL 16..."
  & "$pgBin\pg_ctl.exe" -D $dataDir -l $logFile -o "-p 5432 -h 127.0.0.1" start
  if ($LASTEXITCODE -ne 0) { throw "pg_ctl start failed with exit code $LASTEXITCODE" }
} else {
  Write-Host "PostgreSQL 16 already running."
}

$dbExists = & "$pgBin\psql.exe" -h 127.0.0.1 -p 5432 -U postgres -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='bigballs_mvp'"
if ("$dbExists".Trim() -ne "1") {
  Write-Host "Creating database bigballs_mvp..."
  & "$pgBin\createdb.exe" -h 127.0.0.1 -p 5432 -U postgres bigballs_mvp
  if ($LASTEXITCODE -ne 0) { throw "createdb failed with exit code $LASTEXITCODE" }
} else {
  Write-Host "Database bigballs_mvp already exists."
}

Write-Host "PostgreSQL 16 ready at 127.0.0.1:5432/bigballs_mvp"
