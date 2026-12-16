; Installer hooks (Tauri NSIS). The installer runs as administrator (installMode perMachine), so it
; can let registers and office PCs reach the store server through Windows Firewall, from the local
; network only (remoteip=localsubnet), on any network profile: shops often have their network
; marked "Public". The rule names the bundled Node runtime, which runs the server.

!macro NSIS_HOOK_POSTINSTALL
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Supermarket store server"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="Supermarket store server" dir=in action=allow program="$INSTDIR\node.exe" enable=yes profile=any protocol=TCP remoteip=localsubnet'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Supermarket store server"'
!macroend
