param(
  [string]$TaskName = "AppCommandPCAgent",
  [string]$NodePath = ""
)

$ErrorActionPreference = "Stop"
$agentDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$agentJs = Join-Path $agentDir "agent.js"
if (-not (Test-Path $agentJs)) { throw "No se encuentra agent.js en $agentDir" }

if (-not $NodePath) {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) { $NodePath = $cmd.Source } else { $NodePath = "C:\Program Files\nodejs\node.exe" }
}
if (-not (Test-Path $NodePath)) { throw "No se encontro node.exe. Instala Node.js o pasa -NodePath" }

$action = New-ScheduledTaskAction -Execute $NodePath -Argument "`"$agentJs`"" -WorkingDirectory $agentDir
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 0) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

try { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue } catch {}
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description "Agente AppCommand Center para ejecutar pc_commands (voz/PC)" | Out-Null
Start-ScheduledTask -TaskName $TaskName
Write-Output "OK: tarea $TaskName instalada e iniciada. Logon trigger, sin ventana."
