!macro customUnInstall
  ; Remove the closed-app reminder task and the login entry. Calendar data in %APPDATA%\CALLY is kept.
  nsExec::Exec 'schtasks /Delete /TN "CALLY Reminder Fallback" /F'
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "CALLY"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Buddy"
!macroend
