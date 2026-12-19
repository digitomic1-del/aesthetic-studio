param([string]$Root='C:\Users\W10 GPT\proyectos\estudio-unas')
$hook = @"
#!/bin/sh
powershell -ExecutionPolicy Bypass -WindowStyle Hidden -File "$Root/scripts/sync-tuc.ps1" >/dev/null 2>&1 &
"@
$repos = Get-ChildItem -LiteralPath $Root -Directory -Recurse -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq '.git' } | Select-Object -ExpandProperty FullName
foreach ($gitDir in $repos) {
  $hooks = Join-Path $gitDir 'hooks'
  New-Item -ItemType Directory -Force -Path $hooks | Out-Null
  $path = Join-Path $hooks 'post-commit'
  Set-Content -LiteralPath $path -Value $hook -Encoding ASCII
}
"repos=$($repos.Count)"
