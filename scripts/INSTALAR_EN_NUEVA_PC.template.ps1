param([string]$DestRoot = 'C:\Proyectos')
$ErrorActionPreference = 'Stop'
function Ensure-Cmd($name, $wingetId) {
  if (Get-Command $name -ErrorAction SilentlyContinue) { Write-Host "OK $name"; return }
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    Write-Host "Instalando $name..."
    winget install --id $wingetId -e --source winget --accept-package-agreements --accept-source-agreements
  } else { Write-Warning "No se encontro winget para instalar $name" }
}
Ensure-Cmd node OpenJS.NodeJS.LTS
Ensure-Cmd git Git.Git
Ensure-Cmd gh GitHub.cli

$backupRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$cfg = Join-Path $backupRoot 'Config_Sistema'
$proj = Join-Path $backupRoot 'Proyectos'
New-Item -ItemType Directory -Force -Path $DestRoot | Out-Null

if (Test-Path -LiteralPath (Join-Path $cfg 'git_config.txt')) {
  Get-Content -LiteralPath (Join-Path $cfg 'git_config.txt') | ForEach-Object {
    if ($_ -match '^(?<k>[^=]+)=(?<v>.*)$') { git config --global $matches.k $matches.v | Out-Null }
  }
}
if (Test-Path -LiteralPath (Join-Path $cfg 'ssh')) {
  $destSsh = Join-Path $HOME '.ssh'
  New-Item -ItemType Directory -Force -Path $destSsh | Out-Null
  Copy-Item -Path (Join-Path $cfg 'ssh\*') -Destination $destSsh -Recurse -Force -ErrorAction SilentlyContinue
}
if (Test-Path -LiteralPath (Join-Path $cfg 'opencode-user')) {
  $destOc = Join-Path $HOME '.config\opencode'
  New-Item -ItemType Directory -Force -Path $destOc | Out-Null
  Copy-Item -Path (Join-Path $cfg 'opencode-user\*') -Destination $destOc -Recurse -Force -ErrorAction SilentlyContinue
}

if (Test-Path -LiteralPath $proj) {
  Get-ChildItem -LiteralPath $proj -Directory | ForEach-Object {
    $target = Join-Path $DestRoot $_.Name
    Write-Host "Copiando $($_.Name) -> $target"
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    & robocopy $_.FullName $target /E /R:1 /W:1 /MT:8 | Out-Null
  }
}

Get-ChildItem -LiteralPath $DestRoot -Directory -Recurse -ErrorAction SilentlyContinue | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'package.json') } | ForEach-Object {
  Write-Host "npm install en $($_.FullName)"
  Push-Location $_.FullName
  try { npm install --no-audit --no-fund } finally { Pop-Location }
}

$agent = Get-ChildItem -LiteralPath $DestRoot -Recurse -Filter 'install-startup.ps1' -ErrorAction SilentlyContinue | Where-Object { $_.FullName -match 'pc-agent' } | Select-Object -First 1
if ($agent) {
  $ans = Read-Host 'Configurar AppCommand PC Agent en inicio de Windows? (s/N)'
  if ($ans -match '^(s|si|y|yes)$') { & powershell -ExecutionPolicy Bypass -File $agent.FullName }
}

$urls = @(
  'https://github.com/login',
  'https://supabase.com/dashboard',
  'https://vercel.com/login',
  'https://expo.dev/login',
  'https://www.mercadopago.com.ar/developers/panel'
)
foreach ($u in $urls) { Start-Process $u | Out-Null }
Write-Host 'Restauracion finalizada.'
