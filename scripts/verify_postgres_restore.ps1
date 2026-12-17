# Rehearse backup, restore and the latest migration on a disposable PostgreSQL.
$ErrorActionPreference = 'Stop'
$previousDatabaseUrl = $env:DATABASE_URL
$containerId = $null
$locationPushed = $false

function Invoke-CheckedCommand {
    param([scriptblock]$Command)
    & $Command
    if ($LASTEXITCODE -ne 0) { throw "Command failed with exit code $LASTEXITCODE" }
}

try {
    $password = [guid]::NewGuid().ToString('N')
    $containerId = docker run --rm -d -p 127.0.0.1::5432 -e "POSTGRES_PASSWORD=$password" -e POSTGRES_DB=lumefy_qa postgres:15-alpine
    if ($LASTEXITCODE -ne 0 -or !$containerId) { throw 'Could not start disposable PostgreSQL' }
    $port = (docker port $containerId 5432).Split(':')[-1]
    if ($LASTEXITCODE -ne 0 -or $port -notmatch '^\d+$') { throw 'Invalid PostgreSQL port' }
    $ready = $false
    foreach ($attempt in 1..30) {
        docker exec $containerId pg_isready -h 127.0.0.1 -U postgres -d lumefy_qa 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (!$ready) { throw 'PostgreSQL did not become ready' }
    $env:DATABASE_URL = "postgresql+asyncpg://postgres:${password}@127.0.0.1:${port}/lumefy_qa"
    Push-Location (Join-Path $PSScriptRoot '../backend')
    $locationPushed = $true
    Invoke-CheckedCommand { .\.venv\Scripts\alembic.exe upgrade head }
    Invoke-CheckedCommand { docker exec $containerId psql -v ON_ERROR_STOP=1 -U postgres -d lumefy_qa -c "CREATE TABLE odd_restore_probe (tenant text PRIMARY KEY, value integer NOT NULL); INSERT INTO odd_restore_probe VALUES ('a', 17), ('b', 29);" }
    Invoke-CheckedCommand { docker exec $containerId pg_dump -U postgres -d lumefy_qa -Fc -f /tmp/lumefy_qa.dump }
    Invoke-CheckedCommand { docker exec $containerId createdb -U postgres lumefy_restore }
    Invoke-CheckedCommand { docker exec $containerId pg_restore --exit-on-error --no-owner -U postgres -d lumefy_restore /tmp/lumefy_qa.dump }
    $env:DATABASE_URL = "postgresql+asyncpg://postgres:${password}@127.0.0.1:${port}/lumefy_restore"
    Invoke-CheckedCommand { .\.venv\Scripts\alembic.exe current --check-heads }
    Invoke-CheckedCommand { .\.venv\Scripts\alembic.exe downgrade -1 }
    Invoke-CheckedCommand { .\.venv\Scripts\alembic.exe upgrade head }
    Invoke-CheckedCommand { .\.venv\Scripts\alembic.exe current --check-heads }
    $probe = docker exec $containerId psql -v ON_ERROR_STOP=1 -U postgres -d lumefy_restore -t -A -c "SELECT string_agg(tenant || ':' || value, ',' ORDER BY tenant) FROM odd_restore_probe;"
    if ($LASTEXITCODE -ne 0 -or $probe.Trim() -ne 'a:17,b:29') { throw 'Restored probe differs' }
    Write-Output 'PASS: backup, restore, migration rollback and reapply on disposable PostgreSQL.'
} finally {
    $env:DATABASE_URL = $previousDatabaseUrl
    if ($locationPushed) { Pop-Location }
    if ($containerId) { docker stop $containerId | Out-Null }
}
