; Orbit is now called Skydock. The product name stays "Orbit", because it names the
; install folder and the uninstall entry: a new one would install a second copy.
; Only what people read changes here.

!macro SKYDOCK_RENAME_SHORTCUT folder
  ${If} ${FileExists} "${folder}\Orbit.lnk"
    Delete "${folder}\Skydock.lnk"
    Rename "${folder}\Orbit.lnk" "${folder}\Skydock.lnk"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayName" "Skydock"
  !insertmacro SKYDOCK_RENAME_SHORTCUT "$SMPROGRAMS"
  !insertmacro SKYDOCK_RENAME_SHORTCUT "$DESKTOP"
!macroend

; The finish page makes the desktop shortcut after the hook above.
Function .onGUIEnd
  !insertmacro SKYDOCK_RENAME_SHORTCUT "$DESKTOP"
FunctionEnd

; The uninstaller only knows "Orbit.lnk". An update keeps the shortcuts.
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    !insertmacro UnpinShortcut "$SMPROGRAMS\Skydock.lnk"
    Delete "$SMPROGRAMS\Skydock.lnk"
    !insertmacro UnpinShortcut "$DESKTOP\Skydock.lnk"
    Delete "$DESKTOP\Skydock.lnk"
  ${EndIf}
!macroend
