; The office installation uses no external runtime or network.
; Node is detected or installed on demand by the optional services.
!macro NSIS_HOOK_POSTINSTALL
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "WhooshRocket"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ; Only remove the single file extracted by the legacy installer.
  Delete "$INSTDIR\nodejs\node.exe"
  RMDir "$INSTDIR\nodejs"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "WhooshRocket"
!macroend
