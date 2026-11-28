# Retire the 0.9.4 per-user install at %LOCALAPPDATA%\Programs\hermes-desk.
# Current builds install to Programs\My Bot. Do not touch C:\Project\hermes-desk.
param(
  [ValidateSet("Kill", "Install", "Uninstall")]
  [string]$Mode = "Install",
  [string]$NewDir = "",
  [string]$NewExe = ""
)

$ErrorActionPreference = "SilentlyContinue"
$localPrograms = Join-Path $env:LOCALAPPDATA "Programs"
$oldDirs = @(
  (Join-Path $localPrograms "hermes-desk"),
  (Join-Path $localPrograms "Hermes Desk")
)
$imageNames = @("MyBot.exe", "My Bot.exe", "Hermes Desk.exe", "hermes-desk.exe")

function Test-ReparsePoint([string]$path) {
  if (-not (Test-Path -LiteralPath $path)) { return $false }
  $item = Get-Item -LiteralPath $path -Force
  return [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)
}

function Test-OldInstallPath([string]$path) {
  if (-not $path) { return $false }
  $normalized = $path.Replace("/", "\")
  foreach ($dir in $oldDirs) {
    if ($normalized.StartsWith($dir, "CurrentCultureIgnoreCase")) { return $true }
    if ($normalized.Equals($dir, "CurrentCultureIgnoreCase")) { return $true }
  }
  if ($normalized -match '(?i)\\release\\win-unpacked\\MyBot\.exe$') { return $true }
  return $false
}

function Stop-OldInstallProcesses {
  Get-CimInstance Win32_Process | Where-Object {
    $name = $_.Name
    $path = $_.ExecutablePath
    if ($imageNames -contains $name) { return $true }
    return Test-OldInstallPath $path
  } | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  }
}

function Remove-OldTree([string]$path) {
  if (-not (Test-Path -LiteralPath $path)) { return }
  if (Test-ReparsePoint $path) {
    cmd.exe /d /c "rmdir `"$path`""
    return
  }
  Get-ChildItem -LiteralPath $path -Filter "*.exe" -Recurse -ErrorAction SilentlyContinue | Remove-Item -Force
  Remove-Item -LiteralPath $path -Recurse -Force
}

function Rewrite-Shortcuts([string]$exe, [string]$dir) {
  $roots = @(
    [Environment]::GetFolderPath("Desktop"),
    [Environment]::GetFolderPath("StartMenu"),
    [Environment]::GetFolderPath("Programs"),
    [Environment]::GetFolderPath("Startup"),
    (Join-Path $env:APPDATA "Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"),
    (Join-Path $env:APPDATA "Microsoft\Internet Explorer\Quick Launch\User Pinned\StartMenu")
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) }
  $shell = New-Object -ComObject WScript.Shell
  foreach ($root in $roots) {
    Get-ChildItem -LiteralPath $root -Filter "*.lnk" -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
      $shortcut = $shell.CreateShortcut($_.FullName)
      if (Test-OldInstallPath $shortcut.TargetPath) {
        $shortcut.TargetPath = $exe
        $shortcut.WorkingDirectory = $dir
        $shortcut.IconLocation = "$exe,0"
        try { $shortcut.Save() } catch { Remove-Item -LiteralPath $_.FullName -Force }
      }
    }
  }
}

function Rewrite-RunKeys([string]$exe) {
  foreach ($key in @(
    "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run",
    "HKCU:\Software\Microsoft\Windows\CurrentVersion\RunOnce"
  )) {
    if (-not (Test-Path -LiteralPath $key)) { continue }
    $item = Get-ItemProperty -LiteralPath $key
    foreach ($prop in $item.PSObject.Properties) {
      if ($prop.Value -isnot [string]) { continue }
      if (-not (Test-OldInstallPath $prop.Value)) { continue }
      Set-ItemProperty -LiteralPath $key -Name $prop.Name -Value "`"$exe`""
    }
  }
}

function Remove-OldUninstallKeys {
  $root = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall"
  if (-not (Test-Path -LiteralPath $root)) { return }
  Get-ChildItem -LiteralPath $root | ForEach-Object {
    $row = Get-ItemProperty $_.PSPath
    $name = [string]$row.DisplayName
    $location = [string]$row.InstallLocation
    if ((Test-OldInstallPath $location) -or $name -eq "hermes-desk" -or $name -eq "Hermes Desk") {
      Remove-Item $_.PSPath -Recurse -Force
    }
  }
}

function New-LegacyJunction([string]$link, [string]$target) {
  if (-not $target -or -not (Test-Path -LiteralPath $target)) { return }
  if (Test-Path -LiteralPath $link) { return }
  if ($link.Equals($target, "OrdinalIgnoreCase")) { return }
  cmd.exe /d /c "mklink /J `"$link`" `"$target`""
}

if ($Mode -eq "Kill") {
  Stop-OldInstallProcesses
  exit 0
}

if ($Mode -eq "Uninstall") {
  foreach ($dir in $oldDirs) {
    if (Test-ReparsePoint $dir) { cmd.exe /d /c "rmdir `"$dir`"" }
  }
  exit 0
}

Stop-OldInstallProcesses
if ($NewExe -and $NewDir) {
  Rewrite-Shortcuts $NewExe $NewDir
  Rewrite-RunKeys $NewExe
}
Remove-OldUninstallKeys
foreach ($dir in $oldDirs) {
  if ($NewDir -and $dir.Equals($NewDir, "OrdinalIgnoreCase")) { continue }
  Remove-OldTree $dir
}
if ($NewDir) {
  New-LegacyJunction (Join-Path $localPrograms "hermes-desk") $NewDir
}
Stop-OldInstallProcesses
