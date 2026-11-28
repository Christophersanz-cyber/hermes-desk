; Kill leftover My Bot / hermes-desk processes, then retire Programs\hermes-desk.
; 0.9.4 oneClick used productName hermes-desk → %LOCALAPPDATA%\Programs\hermes-desk.
; Current builds install to Programs\My Bot. Do not abort a silent install.
; Also neutralize leftover product folders under %USERPROFILE% matching My Bot* /
; hermes-desk / Hermes Desk that contain MyBot.exe or hermes-desk.exe, including
; the known extra dir %USERPROFILE%\My Bot .6. Never delete C:\Project\hermes-desk.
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
  nsExec::Exec '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\retire-hermes-desk.ps1" -Mode Install -NewDir "$INSTDIR" -NewExe "$INSTDIR\MyBot.exe"'
  Pop $0
!macroend

!macro customUnInstall
  !insertmacro DeployRetireScript
  nsExec::Exec '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\retire-hermes-desk.ps1" -Mode Uninstall -NewDir "$INSTDIR"'
  Pop $0
!macroend
