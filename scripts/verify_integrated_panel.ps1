# Verify the built Angular panel against the real API and disposable PostgreSQL.
param([switch]$SkipBuild, [switch]$TestPostgres)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$container = $null
$apiProcess = $null
$storefrontProcess = $null
$logs = @()
$storefrontLogs = @()
$previous = @{}
$names = @('DATABASE_URL','POSTGRES_SERVER','POSTGRES_PORT','POSTGRES_USER','POSTGRES_PASSWORD',
           'POSTGRES_DB','SECRET_KEY','FIRST_SUPERUSER','FIRST_SUPERUSER_PASSWORD',
           'ENVIRONMENT','SQL_ECHO','MAIL_DELIVERY_ENABLED','LUMEFY_TEST_DATABASE_URL','LUMEFY_QA_API_ORIGIN','LUMEFY_QA_DISABLE_RATE_LIMIT',
           'PLATFORM_STOREFRONT_DOMAIN','INTERNAL_API_URL','NEXT_PUBLIC_API_URL',
           'NEXT_PUBLIC_PLATFORM_STOREFRONT_DOMAIN','NEXT_PUBLIC_STOREFRONT_ID','PORT','HOSTNAME')
foreach ($name in $names) { $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
try {
    if (!(Test-Path (Join-Path $root 'backend/.venv/Scripts/python.exe'))) { throw 'Falta el entorno Python local' }
    if (!$SkipBuild) {
        Push-Location (Join-Path $root 'frontend_mantis')
        try {
            npm.cmd run build 2>&1 | Out-Null
            if ($LASTEXITCODE -ne 0) { throw 'Falló el build Angular' }
        } finally { Pop-Location }
    }

    $password = [guid]::NewGuid().ToString('N')
    $container = docker run --rm -d -p 127.0.0.1::5432 -e "POSTGRES_PASSWORD=$password" -e POSTGRES_DB=lumefy_qa postgres:15-alpine
    if ($LASTEXITCODE -ne 0 -or !$container) { throw 'No se inició PostgreSQL temporal' }
    $port = (docker port $container 5432).Split(':')[-1]
    if ($LASTEXITCODE -ne 0 -or $port -notmatch '^\d+$') { throw 'Puerto PostgreSQL inválido' }
    $ready = $false
    foreach ($attempt in 1..40) {
        docker exec $container pg_isready -h 127.0.0.1 -U postgres -d lumefy_qa 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (!$ready) { throw 'PostgreSQL no está disponible' }

    $env:POSTGRES_SERVER = '127.0.0.1'
    $env:POSTGRES_PORT = $port
    $env:POSTGRES_USER = 'postgres'
    $env:POSTGRES_PASSWORD = $password
    $env:POSTGRES_DB = 'lumefy_qa'
    $env:DATABASE_URL = "postgresql+asyncpg://postgres:${password}@127.0.0.1:${port}/lumefy_qa"
    $env:SECRET_KEY = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    $env:FIRST_SUPERUSER = 'platform@example.com'
    $env:FIRST_SUPERUSER_PASSWORD = [guid]::NewGuid().ToString('N')
    $env:ENVIRONMENT = 'development'
    $env:MAIL_DELIVERY_ENABLED = 'false'
    $env:LUMEFY_QA_DISABLE_RATE_LIMIT = '1'
    $env:SQL_ECHO = 'false'
    if ($env:LUMEFY_QA_START_STOREFRONT -eq '1') { $env:PLATFORM_STOREFRONT_DOMAIN = 'localhost:3100' }
    Push-Location (Join-Path $root 'backend')
    try {
        if ($TestPostgres) {
            $env:LUMEFY_TEST_DATABASE_URL = $env:DATABASE_URL
            .\.venv\Scripts\python.exe -m pytest tests/test_commercial_http_postgres.py -q
            if ($LASTEXITCODE -ne 0) { throw 'Falló la prueba HTTP con PostgreSQL temporal' }
        }

        $migrationStdout = [System.IO.Path]::GetTempFileName()
        $migrationStderr = [System.IO.Path]::GetTempFileName()
        try {
            $migration = Start-Process -FilePath (Join-Path (Get-Location) '.venv/Scripts/alembic.exe') `
                -ArgumentList @('upgrade','head') -WorkingDirectory (Get-Location) -WindowStyle Hidden -Wait -PassThru `
                -RedirectStandardOutput $migrationStdout -RedirectStandardError $migrationStderr
            if ($migration.ExitCode -ne 0) {
                throw ('Falló la migración de la base temporal: ' + (Get-Content $migrationStderr -Raw))
            }
        } finally {
            Remove-Item $migrationStdout, $migrationStderr -Force -ErrorAction SilentlyContinue
        }
        # Seed a disposable plan with room for the reader account.
        $seedPlan = "INSERT INTO plans (id,name,code,price,currency,duration_days,button_text,features,limits,is_active,is_public,created_at,updated_at) VALUES (gen_random_uuid(),'QA','FREE',0,'USD',30,'QA','{}'::json,json_build_object('users',100),true,true,now(),now()),(gen_random_uuid(),'QA Pro','PRO',49,'USD',30,'QA','{}'::json,json_build_object('users',100),true,true,now(),now());"
        docker exec $container psql -v ON_ERROR_STOP=1 -U postgres -d lumefy_qa -c $seedPlan 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'No se pudo crear el plan temporal' }
        .\.venv\Scripts\python.exe -B ensure_admin_role.py 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'No se pudo crear el administrador SaaS temporal' }
        $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
        $listener.Start()
        $apiPort = $listener.LocalEndpoint.Port
        $listener.Stop()
        $env:LUMEFY_QA_API_ORIGIN = "http://127.0.0.1:$apiPort"
        $logs = @([System.IO.Path]::GetTempFileName(), [System.IO.Path]::GetTempFileName())
        $apiProcess = Start-Process -FilePath (Join-Path (Get-Location) '.venv/Scripts/python.exe') `
            -ArgumentList @('-B','-m','uvicorn','app.main:app','--host','127.0.0.1','--port',"$apiPort") `
            -WorkingDirectory (Get-Location) -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput $logs[0] -RedirectStandardError $logs[1]
    } finally { Pop-Location }

    $ready = $false
    foreach ($attempt in 1..60) {
        if ($apiProcess.HasExited) { throw 'La API local terminó antes de iniciar' }
        try {
            $probe = Invoke-RestMethod -Uri "$env:LUMEFY_QA_API_ORIGIN/readyz" -TimeoutSec 2
            if ($probe.status -eq 'ready') { $ready = $true; break }
        } catch {}
        Start-Sleep -Seconds 1
    }
    if (!$ready) { throw 'La API local no está lista' }
    if ($env:LUMEFY_QA_START_STOREFRONT -eq '1') {
        $env:INTERNAL_API_URL = "$env:LUMEFY_QA_API_ORIGIN/api/v1"
        $env:NEXT_PUBLIC_API_URL = "$env:LUMEFY_QA_API_ORIGIN/api/v1"
        $env:NEXT_PUBLIC_PLATFORM_STOREFRONT_DOMAIN = 'localhost'
        $env:NEXT_PUBLIC_STOREFRONT_ID = 'placeholder'
        $env:PORT = '3100'
        $env:HOSTNAME = '0.0.0.0'
        $storefrontLogs = @([System.IO.Path]::GetTempFileName(), [System.IO.Path]::GetTempFileName())
        Push-Location (Join-Path $root 'storefront_nextmerce')
        try {
            $standaloneRoot = Join-Path (Get-Location) '.next/standalone'
            Copy-Item -LiteralPath (Join-Path (Get-Location) 'public') -Destination (Join-Path $standaloneRoot 'public') -Recurse -Force
            $standaloneNext = Join-Path $standaloneRoot '.next'
            New-Item -ItemType Directory -Path $standaloneNext -Force | Out-Null
            Copy-Item -LiteralPath (Join-Path (Get-Location) '.next/static') -Destination (Join-Path $standaloneNext 'static') -Recurse -Force
            $storefrontProcess = Start-Process -FilePath $env:ComSpec `
                -ArgumentList @('/d','/c','node .next/standalone/server.js') `
                -WorkingDirectory (Get-Location) -WindowStyle Hidden -PassThru `
                -RedirectStandardOutput $storefrontLogs[0] -RedirectStandardError $storefrontLogs[1]
        } finally { Pop-Location }
        $storefrontReady = $false
        foreach ($attempt in 1..60) {
            if ($storefrontProcess.HasExited) { throw 'El storefront Next local terminó antes de iniciar' }
            try {
                $probe = Invoke-WebRequest -Uri 'http://127.0.0.1:3100/healthz' -TimeoutSec 2
                if ($probe.StatusCode -eq 200) { $storefrontReady = $true; break }
            } catch {}
            Start-Sleep -Seconds 1
        }
        if (!$storefrontReady) { throw 'El storefront Next local no respondió en 3100' }
    }
    Push-Location $root
    try {
        node scripts/verify-integrated-panel.mjs
        if ($LASTEXITCODE -ne 0) {
            if ($logs[1] -and (Test-Path -LiteralPath $logs[1])) { Get-Content -LiteralPath $logs[1] -Tail 45 }
            foreach ($log in $storefrontLogs) { if ($log -and (Test-Path -LiteralPath $log)) { Get-Content -LiteralPath $log -Tail 25 } }
            throw 'Falló la verificación integrada'
        }
    } finally { Pop-Location }
} finally {
    if ($storefrontProcess -and !$storefrontProcess.HasExited) { taskkill /PID $storefrontProcess.Id /T /F 2>$null | Out-Null; $storefrontProcess.WaitForExit() }
    if ($apiProcess -and !$apiProcess.HasExited) { taskkill /PID $apiProcess.Id /T /F 2>$null | Out-Null; $apiProcess.WaitForExit() }
    foreach ($log in $storefrontLogs) { if ($log -and (Test-Path -LiteralPath $log)) { Remove-Item -LiteralPath $log -Force -ErrorAction SilentlyContinue } }
    foreach ($log in $logs) { if ($log -and (Test-Path -LiteralPath $log)) { Remove-Item -LiteralPath $log -Force -ErrorAction SilentlyContinue } }
    if ($container) { docker stop $container | Out-Null }
    foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
}
