# Creates "Pipeline" shortcuts on the Desktop and in the Start menu. Run it again any time;
# it just overwrites them. The shortcut runs scripts\launch.mjs: get the latest code,
# rebuild if needed, start Pipeline and open it in its own window.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) {
  Write-Host 'Node.js is not installed. Install the LTS version from https://nodejs.org and run this again.'
  exit 1
}
$shell = New-Object -ComObject WScript.Shell
$places = @(
  [Environment]::GetFolderPath('Desktop'),  # follows OneDrive if the Desktop is redirected
  [Environment]::GetFolderPath('Programs')  # Start menu, so it can be pinned to Start or the taskbar
)
foreach ($dir in $places) {
  $lnk = $shell.CreateShortcut((Join-Path $dir 'Pipeline.lnk'))
  $lnk.TargetPath = $node
  $lnk.Arguments = '"' + (Join-Path $root 'scripts\launch.mjs') + '"'
  $lnk.WorkingDirectory = $root
  $lnk.IconLocation = (Join-Path $root 'assets\pipeline.ico') + ',0'
  $lnk.WindowStyle = 7   # the server window starts minimized
  $lnk.Description = 'Pipeline: get the latest version and open the app'
  $lnk.Save()
  Write-Host "Created $(Join-Path $dir 'Pipeline.lnk')"
}
