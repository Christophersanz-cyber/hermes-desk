# Canonical install is %LOCALAPPDATA%\Programs\My Bot\MyBot.exe.
# oneClick per-user otherwise reuses Programs\hermes-desk (package.json name + old
# InstallLocation). Do not delete that live tree until MyBot.exe is in My Bot.
# Do not touch C:\Project\hermes-desk. Leftover home copy: My Bot .6.
param(
  [ValidateSet("Kill", "Install", "Uninstall", "CleanupShortcuts")]
  [string]$Mode = "Install",
  [string]$NewDir = "",
  [string]$NewExe = "",
  [string]$Desktop = "",
  [string]$StartMenuPrograms = ""
)

$ErrorActionPreference = "SilentlyContinue"
$localPrograms = Join-Path $env:LOCALAPPDATA "Programs"
$canonicalDir = Join-Path $localPrograms "My Bot"
$canonicalExe = Join-Path $canonicalDir "MyBot.exe"
if (-not $NewDir) { $NewDir = $canonicalDir }
if (-not $NewExe) { $NewExe = $canonicalExe }
$oldDirs = @(
  (Join-Path $localPrograms "hermes-desk"),
  (Join-Path $localPrograms "Hermes Desk"),
  (Join-Path $localPrograms "MyBot")
)
$imageNames = @("MyBot.exe", "My Bot.exe", "Hermes Desk.exe", "hermes-desk.exe")
$script:retiredDirs = New-Object System.Collections.Generic.List[string]

function Test-SameDir([string]$left, [string]$right) {
  if (-not $left -or -not $right) { return $false }
  return $left.TrimEnd("\").Equals($right.TrimEnd("\"), "OrdinalIgnoreCase")
}

function Test-ProtectedClone([string]$path) {
  if (-not $path) { return $false }
  $normalized = $path.Replace("/", "\")
  return $normalized -match '(?i)\\Project\\hermes-desk(\\|$)'
}

function Test-CanonicalDir([string]$path) {
  return (Test-SameDir $path $canonicalDir) -or (Test-SameDir $path $NewDir)
}

function Test-LeftoverFolderName([string]$name) {
  if (-not $name) { return $false }
  if ($name -eq "My Bot") { return $false }
  if ($name -like "My Bot*") { return $true }
  return $name -eq "hermes-desk" -or $name -eq "Hermes Desk" -or $name -eq "MyBot"
}

function Test-HasProductExe([string]$dir) {
  foreach ($exe in $imageNames) {
    if (Test-Path -LiteralPath (Join-Path $dir $exe)) { return $true }
  }
  return $false
}

function Add-RetiredDir([string]$dir) {
  if (-not $dir) { return }
  if (Test-ProtectedClone $dir) { return }
  if (Test-CanonicalDir $dir) { return }
  foreach ($existing in $script:retiredDirs) {
    if ($existing.Equals($dir, "OrdinalIgnoreCase")) { return }
  }
  [void]$script:retiredDirs.Add($dir)
}

function Find-LeftoverProductDirs {
  $script:retiredDirs.Clear()
  foreach ($dir in $oldDirs) { Add-RetiredDir $dir }
  Add-RetiredDir (Join-Path $env:USERPROFILE "My Bot .6")
  $roots = @(
    $env:USERPROFILE,
    (Join-Path $env:USERPROFILE "Desktop"),
    (Join-Path $env:USERPROFILE "Downloads")
  )
  foreach ($root in $roots) {
    if (-not (Test-Path -LiteralPath $root)) { continue }
    Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue | ForEach-Object {
      if (-not (Test-LeftoverFolderName $_.Name)) { return }
      if (-not (Test-HasProductExe $_.FullName)) { return }
      Add-RetiredDir $_.FullName
    }
  }
}

function Test-OldInstallPath([string]$path) {
  if (-not $path) { return $false }
  if (Test-ProtectedClone $path) {
    return $path -match '(?i)\\release\\win-unpacked\\MyBot\.exe$'
  }
  if (Test-CanonicalDir $path) { return $false }
  $normalized = $path.Replace("/", "\")
  if ($normalized.StartsWith($canonicalDir, "CurrentCultureIgnoreCase")) { return $false }
  foreach ($dir in $script:retiredDirs) {
    if ($normalized.StartsWith($dir, "CurrentCultureIgnoreCase")) { return $true }
    if ($normalized.Equals($dir, "CurrentCultureIgnoreCase")) { return $true }
  }
  if ($normalized -match '(?i)\\release\\win-unpacked\\MyBot\.exe$') { return $true }
  if ($normalized -match '(?i)\\My Bot \.6\\') { return $true }
  return $false
}

function Stop-OldInstallProcesses {
  Get-CimInstance Win32_Process | Where-Object {
    $name = $_.Name
    $path = $_.ExecutablePath
    if ($path -and $path.StartsWith($canonicalDir, "CurrentCultureIgnoreCase")) { return $false }
    if ($imageNames -contains $name) { return $true }
    return Test-OldInstallPath $path
  } | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  }
}

function Remove-OldTree([string]$path) {
  if (-not $path -or -not (Test-Path -LiteralPath $path)) { return }
  if (Test-ProtectedClone $path) { return }
  if (Test-CanonicalDir $path) { return }
  # rmdir without /s unlinks a junction and does not follow it into Programs\My Bot.
  cmd.exe /d /c "rmdir `"$path`""
  if (-not (Test-Path -LiteralPath $path)) { return }
  Get-ChildItem -LiteralPath $path -Filter "*.exe" -Recurse -ErrorAction SilentlyContinue | Remove-Item -Force
  Remove-Item -LiteralPath $path -Recurse -Force
}

function Copy-Tree([string]$from, [string]$to) {
  if (-not (Test-Path -LiteralPath $from)) { return }
  if (Test-SameDir $from $to) { return }
  New-Item -ItemType Directory -Path $to -Force | Out-Null
  Copy-Item -Path (Join-Path $from "*") -Destination $to -Recurse -Force
}

function Ensure-CanonicalInstall {
  if (Test-Path -LiteralPath $canonicalExe) { return }
  $sources = @(
    $NewDir,
    (Join-Path $localPrograms "hermes-desk"),
    (Join-Path $localPrograms "MyBot"),
    (Join-Path $localPrograms "Hermes Desk")
  )
  foreach ($src in $sources) {
    if (Test-CanonicalDir $src) { continue }
    $srcExe = Join-Path $src "MyBot.exe"
    if (-not (Test-Path -LiteralPath $srcExe)) { $srcExe = Join-Path $src "hermes-desk.exe" }
    if (-not (Test-Path -LiteralPath $srcExe)) { continue }
    Copy-Tree $src $canonicalDir
    if (Test-Path -LiteralPath $canonicalExe) { return }
    $dest = Join-Path $canonicalDir "MyBot.exe"
    if (-not (Test-Path -LiteralPath $dest)) { Copy-Item -LiteralPath $srcExe -Destination $dest -Force }
    if (Test-Path -LiteralPath $canonicalExe) { return }
  }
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
    if (Test-CanonicalDir $location) { return }
    if ((Test-OldInstallPath $location) -or $name -eq "hermes-desk" -or $name -eq "Hermes Desk") {
      Remove-Item $_.PSPath -Recurse -Force
    }
  }
}

function Get-ShortcutTarget([string]$path) {
  if (-not $path -or -not (Test-Path -LiteralPath $path)) { return "" }
  $shell = New-Object -ComObject WScript.Shell
  return [string]$shell.CreateShortcut($path).TargetPath
}

function Test-ThisAppTarget([string]$target, [string]$exe) {
  if (-not $target -or -not $exe) { return $false }
  return $target.TrimEnd("\").Equals($exe.TrimEnd("\"), "OrdinalIgnoreCase")
}

function Remove-OwnedLegacyShortcut([string]$folder, [string]$exe, [bool]$requireNew) {
  if (-not $folder -or -not $exe) { return }
  $legacy = Join-Path $folder "My Bot.lnk"
  $current = Join-Path $folder "Elevate OS.lnk"
  if ($requireNew -and -not (Test-Path -LiteralPath $current)) { return }
  if (-not (Test-Path -LiteralPath $legacy)) { return }
  $target = Get-ShortcutTarget $legacy
  if (-not (Test-ThisAppTarget $target $exe)) { return }
  Remove-Item -LiteralPath $legacy -Force
}

function Clear-OwnedLegacyShortcuts([string]$desktop, [string]$programs, [string]$exe, [bool]$requireNew) {
  Remove-OwnedLegacyShortcut $desktop $exe $requireNew
  Remove-OwnedLegacyShortcut $programs $exe $requireNew
}

function Resolve-DesktopFolder {
  if ($Desktop) { return $Desktop }
  return [Environment]::GetFolderPath("Desktop")
}

function Resolve-StartMenuPrograms {
  if ($StartMenuPrograms) { return $StartMenuPrograms }
  return [Environment]::GetFolderPath("Programs")
}

function New-LegacyJunction([string]$link, [string]$target) {
  if (-not $target -or -not (Test-Path -LiteralPath $target)) { return }
  if (Test-SameDir $link $target) { return }
  if (Test-Path -LiteralPath $link) { return }
  cmd.exe /d /c "mklink /J `"$link`" `"$target`""
}

Find-LeftoverProductDirs

if ($Mode -eq "Kill") {
  Stop-OldInstallProcesses
  exit 0
}

if ($Mode -eq "CleanupShortcuts") {
  Clear-OwnedLegacyShortcuts (Resolve-DesktopFolder) (Resolve-StartMenuPrograms) $NewExe $true
  exit 0
}

if ($Mode -eq "Uninstall") {
  Clear-OwnedLegacyShortcuts (Resolve-DesktopFolder) (Resolve-StartMenuPrograms) $NewExe $false
  foreach ($dir in $oldDirs) {
    cmd.exe /d /c "rmdir `"$dir`""
  }
  exit 0
}

Stop-OldInstallProcesses
Ensure-CanonicalInstall
if (-not (Test-Path -LiteralPath $canonicalExe)) { exit 1 }
Rewrite-Shortcuts $canonicalExe $canonicalDir
Rewrite-RunKeys $canonicalExe
Remove-OldUninstallKeys
foreach ($dir in @($script:retiredDirs)) {
  Remove-OldTree $dir
}
New-LegacyJunction (Join-Path $localPrograms "hermes-desk") $canonicalDir
Stop-OldInstallProcesses
