; Node.js is installed into the app folder while the exe installs. FreeLLMAPI
; is started by the app itself, because it needs the per-install encryption key.
; The official MSI installs per-machine (Program Files + HKLM), which fails for
; the non-admin current-user installer this app ships. The portable win-x64 zip
; has the same node.exe and needs no elevation, so node.exe is pulled out of it.

!define NODE_VERSION "v24.22.0"
!define NODE_ZIP_URL "https://nodejs.org/dist/${NODE_VERSION}/node-${NODE_VERSION}-win-x64.zip"
!define NODE_REG_KEY "Software\Node.js"

!macro NSIS_HOOK_PREINSTALL
  ${If} ${FileExists} "$INSTDIR\nodejs\node.exe"
    DetailPrint "Node.js is already installed, skipping."
    Goto node_done
  ${EndIf}

  ; A machine-wide Node from the official MSI is usable too.
  ReadRegStr $0 HKCU "${NODE_REG_KEY}" "InstallPath"
  ${If} $0 == ""
    ReadRegStr $0 HKLM "${NODE_REG_KEY}" "InstallPath"
  ${EndIf}
  ${If} $0 != ""
  ${AndIf} ${FileExists} "$0\node.exe"
    DetailPrint "Node.js is already installed, skipping."
    Goto node_done
  ${EndIf}

  DetailPrint "Downloading Node.js..."
  Delete "$TEMP\node-win-x64.zip"
  NSISdl::download /TIMEOUT=600000 "${NODE_ZIP_URL}" "$TEMP\node-win-x64.zip"
  Pop $1
  ${If} $1 != "success"
    MessageBox MB_ICONSTOP "Node.js 下载失败（$1）。请检查网络后重新安装。"
    Abort
  ${EndIf}

  DetailPrint "Installing Node.js..."
  CreateDirectory "$INSTDIR\nodejs"
  ; The paths go in as arguments so the script stays ASCII: the install folder
  ; is named in Chinese and NSIS writes files in the ANSI code page.
  FileOpen $4 "$TEMP\node-extract.ps1" w
  FileWrite $4 "param([string]$$Zip, [string]$$Dest)$\r$\n"
  FileWrite $4 "$$ErrorActionPreference = 'Stop'$\r$\n"
  FileWrite $4 "Add-Type -AssemblyName System.IO.Compression.FileSystem$\r$\n"
  FileWrite $4 "$$archive = [System.IO.Compression.ZipFile]::OpenRead($$Zip)$\r$\n"
  FileWrite $4 "try {$\r$\n"
  FileWrite $4 "  $$entry = $$archive.Entries | Where-Object { $$_.FullName -like '*/node.exe' } | Select-Object -First 1$\r$\n"
  FileWrite $4 "  if (-not $$entry) { throw 'node.exe is missing from the archive' }$\r$\n"
  FileWrite $4 "  [System.IO.Compression.ZipFileExtensions]::ExtractToFile($$entry, $$Dest, $$true)$\r$\n"
  FileWrite $4 "} finally {$\r$\n"
  FileWrite $4 "  $$archive.Dispose()$\r$\n"
  FileWrite $4 "}$\r$\n"
  FileClose $4
  nsExec::ExecToStack 'powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$TEMP\node-extract.ps1" "$TEMP\node-win-x64.zip" "$INSTDIR\nodejs\node.exe"'
  Pop $2
  Pop $3
  Delete "$TEMP\node-extract.ps1"
  Delete "$TEMP\node-win-x64.zip"
  ${IfNot} ${FileExists} "$INSTDIR\nodejs\node.exe"
    DetailPrint "Node.js extract output: $3"
    MessageBox MB_ICONSTOP "Node.js 解压失败（退出码 $2）。请检查网络和磁盘空间后重新安装。"
    Abort
  ${EndIf}

  node_done:
!macroend

; Files are copied before this runs, so the bundled runtime is already in place.
!macro NSIS_HOOK_POSTINSTALL
  ; Older versions put a desktop pet in the login autostart; it is gone now, so
  ; drop the leftover Run value rather than launching the app on every login.
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "WhooshRocket"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ; FreeLLMAPI may be running on the Node unpacked into this install.
  ; Stop those copies before deleting node.exe.
  FileOpen $0 "$TEMP\node-stop.ps1" w
  FileWrite $0 "param([string]$$Node)$\r$\n"
  FileWrite $0 "Get-Process -Name node -ErrorAction SilentlyContinue | Where-Object { $$_.Path -eq $$Node } | Stop-Process -Force -ErrorAction SilentlyContinue$\r$\n"
  FileClose $0
  nsExec::ExecToStack 'powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$TEMP\node-stop.ps1" "$INSTDIR\nodejs\node.exe"'
  Pop $0
  Pop $1
  Delete "$TEMP\node-stop.ps1"
  Sleep 500
  RMDir /r "$INSTDIR\nodejs"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "WhooshRocket"
!macroend
