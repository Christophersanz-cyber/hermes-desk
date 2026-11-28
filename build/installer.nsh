; Kill every My Bot process before files are replaced. Tray hide-on-close keeps
; MyBot.exe running. electron-builder's default silent running-app check can
; abort and leave the previous binary on disk.
!macro StopMyBotProcesses
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM MyBot.exe /T'
  Pop $0
  nsExec::Exec '"$SYSDIR\cmd.exe" /C taskkill /F /IM "My Bot.exe" /T'
  Pop $0
  nsExec::Exec '"$SYSDIR\cmd.exe" /C taskkill /F /IM "Hermes Desk.exe" /T'
  Pop $0
  nsExec::Exec '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { $$n = $$_.Name; $$p = $$_.ExecutablePath; if ($$n -eq ''MyBot.exe'' -or $$n -eq ''My Bot.exe'' -or $$n -eq ''Hermes Desk.exe'') { $$true } elseif ($$p -and $$p.StartsWith(''$INSTDIR'', ''CurrentCultureIgnoreCase'')) { $$true } else { $$false } } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"'
  Pop $0
!macroend

!macro customInit
  !insertmacro StopMyBotProcesses
  Sleep 1200
!macroend

!macro customCheckAppRunning
  StrCpy $R1 0
  kill_loop:
    !insertmacro StopMyBotProcesses
    Sleep 400
    nsExec::Exec '"$SYSDIR\cmd.exe" /C tasklist /FI "IMAGENAME eq MyBot.exe" /NH | "$SYSDIR\findstr.exe" /I /C:"MyBot.exe"'
    Pop $R0
    IntOp $R1 $R1 + 1
    ${if} $R0 == 0
      ${if} $R1 < 12
        Goto kill_loop
      ${endif}
    ${endif}
!macroend

!macro customInstall
  !insertmacro StopMyBotProcesses
  Delete "$DESKTOP\Hermes Desk.lnk"
  Delete "$SMPROGRAMS\Hermes Desk.lnk"
  Delete "$SMPROGRAMS\My Bot\Hermes Desk.lnk"
  Delete "$SMPROGRAMS\Hermes Desk\Hermes Desk.lnk"
!macroend
