param(
  [string]$BackupLabel = 'TUC',
  [string[]]$ProjectRoots = @(
    'C:\Users\W10 GPT\proyectos\estudio-unas',
    'C:\Users\W10 GPT\scripts',
    'C:\Users\W10 GPT\src'
  )
)
$ErrorActionPreference = 'Stop'
$logPath = Join-Path 'C:\Users\W10 GPT\proyectos\estudio-unas' '.tuc-sync.log'
function Write-Log([string]$msg) {
  $line = "{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  Add-Content -LiteralPath $logPath -Value $line -Encoding UTF8
}
try {
  $vol = Get-Volume -ErrorAction SilentlyContinue | Where-Object { $_.FileSystemLabel -ieq $BackupLabel } | Select-Object -First 1
  if (-not $vol -or -not $vol.DriveLetter) {
    Write-Log "WARN TUC no conectado (etiqueta $BackupLabel). Respaldo omitido."
    exit 0
  }
  $drive = "$($vol.DriveLetter):\"
  $root = Join-Path $drive 'RESPALDO_DEV_MIGRACION'
  $projDestRoot = Join-Path $root 'Proyectos'
  $cfgDest = Join-Path $root 'Config_Sistema'
  New-Item -ItemType Directory -Force -Path $root,$projDestRoot,$cfgDest | Out-Null

  $excludeDirs = @('node_modules','.next','.expo','dist','build','.turbo','coverage')
  foreach ($src in $ProjectRoots) {
    if (-not (Test-Path -LiteralPath $src)) { Write-Log "SKIP no existe: $src"; continue }
    $name = Split-Path -Leaf $src
    $dst = Join-Path $projDestRoot $name
    New-Item -ItemType Directory -Force -Path $dst | Out-Null
    $args = @($src, $dst, '/MIR', '/FFT', '/R:1', '/W:1', '/MT:8', '/XD') + $excludeDirs + @('/XF', '*.tmp')
    $out = & robocopy @args 2>&1
    $code = $LASTEXITCODE
    if ($code -gt 7) { Write-Log "ERROR robocopy $name exit=$code"; exit $code }
    Write-Log "OK robocopy $name exit=$code"
  }

  $mainRepo = 'C:\Users\W10 GPT\proyectos\estudio-unas'
  try { git config --global --list | Set-Content -LiteralPath (Join-Path $cfgDest 'git_config.txt') -Encoding UTF8 } catch { Write-Log "WARN git config: $($_.Exception.Message)" }
  try { npm list -g --depth=0 | Set-Content -LiteralPath (Join-Path $cfgDest 'npm_globals.txt') -Encoding UTF8 } catch { Write-Log "WARN npm globals: $($_.Exception.Message)" }
  $ssh = Join-Path $HOME '.ssh'
  if (Test-Path -LiteralPath $ssh) { & robocopy $ssh (Join-Path $cfgDest 'ssh') /MIR /R:1 /W:1 /MT:8 | Out-Null; if ($LASTEXITCODE -gt 7) { exit $LASTEXITCODE } }
  $oc1 = 'C:\Users\W10 GPT\.config\opencode'
  if (Test-Path -LiteralPath $oc1) { & robocopy $oc1 (Join-Path $cfgDest 'opencode-user') /MIR /R:1 /W:1 /MT:8 | Out-Null; if ($LASTEXITCODE -gt 7) { exit $LASTEXITCODE } }
  $oc2 = Join-Path $mainRepo 'opencode.json'
  if (Test-Path -LiteralPath $oc2) { Copy-Item -LiteralPath $oc2 -Destination (Join-Path $cfgDest 'opencode.repo.json') -Force }

  $lastCommit = ''
  try { $lastCommit = (git -C $mainRepo log -1 --format='%H %cs %s' 2>$null) } catch {}
  $stamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
  @("ULTIMO_RESPALDO=$stamp","REPO=$mainRepo","ULTIMO_COMMIT=$lastCommit","LABEL=$BackupLabel") | Set-Content -LiteralPath (Join-Path $cfgDest 'ULTIMO_RESPALDO.txt') -Encoding UTF8
  @("ULTIMO_RESPALDO=$stamp","REPO=$mainRepo","ULTIMO_COMMIT=$lastCommit","LABEL=$BackupLabel") | Set-Content -LiteralPath (Join-Path $root 'ULTIMO_RESPALDO.txt') -Encoding UTF8

  foreach ($f in @('INSTALAR_EN_NUEVA_PC.ps1','EJECUTAR_RESTAURACION.bat','CUENTAS_Y_SERVICIOS.md')) {
    $src = Join-Path $root $f
    if (Test-Path -LiteralPath $src) { Write-Log "KEEP $f" }
  }
  Write-Log "OK sync completo en $root"
  exit 0
} catch {
  try { Write-Log "ERROR $($_.Exception.Message)" } catch {}
  exit 1
}
