!macro customInit
  nsExec::Exec 'taskkill /F /IM MyBot.exe /T'
  nsExec::Exec 'taskkill /F /IM "My Bot.exe" /T'
  Sleep 800
!macroend

!macro customInstall
  nsExec::Exec 'taskkill /F /IM MyBot.exe /T'
  nsExec::Exec 'taskkill /F /IM "My Bot.exe" /T'
!macroend
