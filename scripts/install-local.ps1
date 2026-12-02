$ErrorActionPreference = "Stop"
$ProjectDir = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectDir

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Falta Node.js 24+." }
if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) { throw "Falta pnpm 9." }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw "Falta Docker Desktop con Compose v2." }

$NodeMajor = [int](node -p "process.versions.node.split('.')[0]")
if ($NodeMajor -lt 24) { throw "Se requiere Node.js 24+." }
docker compose version | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Se requiere Docker Compose v2." }
pnpm install --frozen-lockfile
if ($LASTEXITCODE -ne 0) { throw "Fallo pnpm install." }
if (-not (Test-Path ".env.local")) { pnpm local:init }
if ($LASTEXITCODE -ne 0) { throw "Fallo la inicializacion local." }
pnpm local:doctor
if ($LASTEXITCODE -ne 0) { throw "El diagnostico local fallo." }
docker compose --env-file .env.local up -d --build
if ($LASTEXITCODE -ne 0) { throw "Docker Compose no pudo iniciar la aplicacion." }

Write-Host "Aplicacion disponible localmente. Revisa pnpm dev:logs si algun servicio no inicia."
