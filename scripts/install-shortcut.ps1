# Creates a Windows Desktop shortcut, Start Menu entry, and gizmo:// URL protocol handler.
$ErrorActionPreference = "Stop"
$AppDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ElectronExe = Join-Path $AppDir "node_modules\electron\dist\electron.exe"
$IconPath = Join-Path $AppDir "assets\icon.ico"

if (-not (Test-Path (Join-Path $AppDir "dist\index.html"))) {
  Push-Location $AppDir
  npm run build:renderer
  Pop-Location
}

$WshShell = New-Object -ComObject WScript.Shell
$Targets = @(
  (Join-Path ([Environment]::GetFolderPath("Desktop")) "Gizmo Desktop.lnk"),
  (Join-Path ([Environment]::GetFolderPath("Programs")) "Gizmo Desktop.lnk")
)

foreach ($Lnk in $Targets) {
  $Shortcut = $WshShell.CreateShortcut($Lnk)
  $Shortcut.TargetPath = $ElectronExe
  $Shortcut.Arguments = "`"$AppDir`""
  $Shortcut.WorkingDirectory = $AppDir
  $Shortcut.Description = "Gizmo Desktop - AI Code, Work, Agent & Hey Gizmo Skydive Studio"
  if (Test-Path $IconPath) {
    $Shortcut.IconLocation = "$IconPath,0"
  } elseif (Test-Path $ElectronExe) {
    $Shortcut.IconLocation = "$ElectronExe,0"
  }
  $Shortcut.Save()
  Write-Host "Created shortcut: $Lnk"
}

# Register gizmo:// deep-link protocol for current user (no admin needed)
$RegBase = "HKCU:\Software\Classes\gizmo"
New-Item -Path "$RegBase\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path $RegBase -Name "(Default)" -Value "URL:Gizmo Desktop Protocol"
Set-ItemProperty -Path $RegBase -Name "URL Protocol" -Value ""
Set-ItemProperty -Path "$RegBase\shell\open\command" -Name "(Default)" -Value "`"$ElectronExe`" `"$AppDir`" `"%1`""
Write-Host "Registered gizmo:// protocol handler."
Write-Host "Using icon: $IconPath"
