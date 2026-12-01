; Instala o Microsoft Visual C++ Redistributable (x64) se ele faltar.
; O motor de IA (PyTorch, usado pelo Whisper) precisa dele; muitos PCs já têm, um Windows novo pode não ter.
!macro customInstall
  ReadRegDWORD $0 HKLM "SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64" "Installed"
  ${If} $0 != 1
    DetailPrint "Instalando o Microsoft Visual C++ Redistributable..."
    File /oname=$PLUGINSDIR\vc_redist.x64.exe "${BUILD_RESOURCES_DIR}\vc_redist.x64.exe"
    ; ShellExecute (e não CreateProcess): o vc_redist pede permissão de administrador sozinho
    ExecShellWait "open" "$PLUGINSDIR\vc_redist.x64.exe" "/install /quiet /norestart"
  ${EndIf}
!macroend
