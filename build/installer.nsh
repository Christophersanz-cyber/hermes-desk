; Kill leftover Elevate OS / hermes-desk processes, then retire Programs\hermes-desk.
; 0.9.4 oneClick used productName hermes-desk → %LOCALAPPDATA%\Programs\hermes-desk.
; electron-builder oneClick per-user still uses package.json name as APP_FILENAME
; (hermes-desk) and reuses HKCU InstallLocation, so /S would keep writing into
; Programs\hermes-desk and never create Programs\My Bot. preInit forces the
; canonical dir. Do not abort a silent install. Never delete C:\Project\hermes-desk.
; Leftover home copies include %USERPROFILE%\My Bot .6.
!macro preInit
  SetRegView 64
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$LOCALAPPDATA\Programs\My Bot"
  WriteRegExpandStr HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation "$LOCALAPPDATA\Programs\My Bot"
!macroend

!macro StopMyBotProcesses
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM MyBot.exe /T'
  Pop $0
  nsExec::Exec '"$SYSDIR\cmd.exe" /C taskkill /F /IM "My Bot.exe" /T'
  Pop $0
  nsExec::Exec '"$SYSDIR\cmd.exe" /C taskkill /F /IM "Hermes Desk.exe" /T'
  Pop $0
  nsExec::Exec '"$SYSDIR\cmd.exe" /C taskkill /F /IM hermes-desk.exe /T'
  Pop $0
  nsExec::Exec '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\retire-hermes-desk.ps1" -Mode Kill'
  Pop $0
!macroend

!macro DeployRetireScript
  InitPluginsDir
  File "/oname=$PLUGINSDIR\retire-hermes-desk.ps1" "${BUILD_RESOURCES_DIR}\retire-hermes-desk.ps1"
!macroend

!macro customInit
  !insertmacro DeployRetireScript
  !insertmacro StopMyBotProcesses
  Sleep 1200
!macroend

!macro customCheckAppRunning
  !insertmacro DeployRetireScript
  StrCpy $R1 0
  kill_loop:
    !insertmacro StopMyBotProcesses
    Sleep 400
    nsExec::Exec '"$SYSDIR\cmd.exe" /C tasklist /FI "IMAGENAME eq MyBot.exe" /NH | "$SYSDIR\findstr.exe" /I /C:"MyBot.exe"'
    Pop $R0
    nsExec::Exec '"$SYSDIR\cmd.exe" /C tasklist /FI "IMAGENAME eq hermes-desk.exe" /NH | "$SYSDIR\findstr.exe" /I /C:"hermes-desk.exe"'
    Pop $R2
    IntOp $R1 $R1 + 1
    ${if} $R0 == 0
      ${if} $R1 < 12
        Goto kill_loop
      ${endif}
    ${endif}
    ${if} $R2 == 0
      ${if} $R1 < 12
        Goto kill_loop
      ${endif}
    ${endif}
!macroend

!macro customInstall
  !insertmacro DeployRetireScript
  !insertmacro StopMyBotProcesses
  StrCpy $R9 "$LOCALAPPDATA\Programs\My Bot"
  CreateDirectory "$R9"
  IfFileExists "$INSTDIR\MyBot.exe" 0 skip_copy
    StrCmp "$INSTDIR" "$R9" skip_copy
    CopyFiles /SILENT "$INSTDIR\*.*" "$R9"
  skip_copy:
  nsExec::Exec '"$SYSDIR\cmd.exe" /C ""$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\retire-hermes-desk.ps1" -Mode Install -NewDir "$R9" -NewExe "$R9\MyBot.exe""'
  Pop $0
  IfFileExists "$R9\MyBot.exe" 0 skip_links
    CreateShortCut "$SMPROGRAMS\Elevate OS.lnk" "$R9\MyBot.exe"
    CreateShortCut "$DESKTOP\Elevate OS.lnk" "$R9\MyBot.exe"
    nsExec::Exec '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\retire-hermes-desk.ps1" -Mode CleanupShortcuts -NewExe "$R9\MyBot.exe" -Desktop "$DESKTOP" -StartMenuPrograms "$SMPROGRAMS"'
    Pop $0
  skip_links:
!macroend

!macro customUnInstall
  !insertmacro DeployRetireScript
  nsExec::Exec '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\retire-hermes-desk.ps1" -Mode Uninstall -NewExe "$LOCALAPPDATA\Programs\My Bot\MyBot.exe" -Desktop "$DESKTOP" -StartMenuPrograms "$SMPROGRAMS"'
  Pop $0
  Delete "$SMPROGRAMS\Elevate OS.lnk"
  Delete "$DESKTOP\Elevate OS.lnk"
!macroend
