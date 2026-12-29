Target {{installer_target}}
Unicode {{unicode}}
ManifestDPIAware true
; Add in `dpiAwareness` `PerMonitorV2` to manifest for Windows 10 1607+ (note this should not affect lower versions since they should be able to ignore this and pick up `dpiAware` `true` set by `ManifestDPIAware true`)
; Currently undocumented on NSIS's website but is in the Docs folder of source tree, see
; https://github.com/kichik/nsis/blob/5fc0b87b819a9eec006df4967d08e522ddd651c9/Docs/src/attributes.but#L286-L300
; https://github.com/tauri-apps/tauri/pull/10106
ManifestDPIAwareness PerMonitorV2

!if "{{compression}}" == "none"
  SetCompress off
!else
  ; Set the compression algorithm. We default to LZMA.
  SetCompressor /SOLID "{{compression}}"
  !if "{{compression}}" == "lzma"
    SetCompressorDictSize 32
  !endif
!endif

; Keep above !include to stay ahead of any plugin command
; see https://github.com/tauri-apps/tauri/pull/15422#discussion_r3289239624
{{#if signed_plugins_path}}
!addplugindir "{{signed_plugins_path}}"
{{else}}
{{#each additional_plugins_paths}}
!addplugindir "{{this}}"
{{/each}}
{{/if}}

!include MUI2.nsh
!include FileFunc.nsh
!include x64.nsh
!include WordFunc.nsh
!include "FileAssociation.nsh"
!include "Win\COM.nsh"
!include "Win\Propkey.nsh"
!include "Win\RestartManager.nsh"
!include "StrFunc.nsh"
${StrCase}
${StrLoc}

; The tauri directory, i.e. the one holding `tauri.conf.json`. Defined here
; rather than with the other defines below because the installer hooks are
; included on the next line and a hook can only use what is already defined,
; and pointing at a file kept next to the config is what a hook needs it for:
;   !define MUI_UNICON "${TAURIDIR}\nsis\uninstall.ico"
{{#if tauri_dir}}
!define TAURIDIR "{{tauri_dir}}"
{{/if}}

{{#if installer_hooks}}
!include "{{installer_hooks}}"
{{/if}}

!define MANUFACTURER "{{manufacturer}}"
!define PRODUCTNAME "{{product_name}}"
!define VERSION "{{version}}"
!define VERSIONWITHBUILD "{{version_with_build}}"
!define HOMEPAGE "{{homepage}}"
!define INSTALLMODE "{{install_mode}}"
!define LICENSE "{{license}}"
!define INSTALLERICON "{{installer_icon}}"
!define SIDEBARIMAGE "{{sidebar_image}}"
!define HEADERIMAGE "{{header_image}}"
!define UNINSTALLERICON "{{uninstaller_icon}}"
!define UNINSTALLERHEADERIMAGE "{{uninstaller_header_image}}"
!define MAINBINARYNAME "{{main_binary_name}}"
!define MAINBINARYSRCPATH "{{main_binary_path}}"
!define BUNDLEID "{{bundle_id}}"
!define COPYRIGHT "{{copyright}}"
!define OUTFILE "{{out_file}}"
!define ARCH "{{arch}}"
!define ALLOWDOWNGRADES "{{allow_downgrades}}"
!define DISPLAYLANGUAGESELECTOR "{{display_language_selector}}"
!define INSTALLWEBVIEW2MODE "{{install_webview2_mode}}"
!define WEBVIEW2INSTALLERARGS "{{webview2_installer_args}}"
!define WEBVIEW2BOOTSTRAPPERPATH "{{webview2_bootstrapper_path}}"
!define WEBVIEW2INSTALLERPATH "{{webview2_installer_path}}"
!define MINIMUMWEBVIEW2VERSION "{{minimum_webview2_version}}"
!define WINDOWSUNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall"
!define UNINSTKEY "${WINDOWSUNINSTKEY}\${PRODUCTNAME}"
!define MANUKEY "Software\${MANUFACTURER}"
!define MANUPRODUCTKEY "${MANUKEY}\${PRODUCTNAME}"
!define UNINSTALLERSIGNCOMMAND "{{uninstaller_sign_cmd}}"
!define ESTIMATEDSIZE "{{estimated_size}}"
!define STARTMENUFOLDER "{{start_menu_folder}}"

# additional plugins
;
; Keep above the includes below, they use plugin commands
!addplugindir "${ADDITIONALPLUGINSPATH}"

; Command line arguments without the executable path
Var InstallerArgs

; Command line flags, set to 1 when the flag was passed to the installer
Var PassiveMode    ; /P
Var UpdateMode     ; /UPDATE
Var NoShortcutMode ; /NS

; Start menu folder picked in the start menu page,
; also used by the uninstaller to find the shortcut to delete
Var AppStartMenuFolder

; Uninstall registry key of a previous WiX installation,
; empty when we are not migrating away from WiX
Var WixUninstallKey

; Install directory of a previous installation, read from the registry
Var PreviousInstallDir

; Main binary name of a previous installation, read from the registry.
; We used to use the product name as main binary name,
; so this is not necessarily `${MAINBINARYNAME}.exe`
Var OldMainBinaryName

; Install directory passed with `/D=`, empty if there is none.
; Kept because `MULTIUSER_INIT` overwrites $INSTDIR when install mode is `both`
Var CmdLineInstallDir

; Version of a previous installation, empty if there is none
Var ExistingVersion

; How ${VERSION} compares to the version of a previous installation,
; 0 if equal, 1 if we are upgrading and -1 if we are downgrading
Var VersionCompareResult

; Macros and variables only, with no instructions and no dependency on installer
; state, so that they stay safe to include from anywhere in a template
!include "console.nsh"
!include "context.nsh"
!include "dpi.nsh"
!include "process.nsh"
!include "shell.nsh"

; Functions built on top of the macros above
!include "shortcuts.nsh"

Name "${PRODUCTNAME}"
BrandingText "${COPYRIGHT}"
OutFile "${OUTFILE}"

; We don't actually use this value as default install path,
; it's just for nsis to append the product name folder in the directory selector
; https://nsis.sourceforge.io/Reference/InstallDir
!define PLACEHOLDER_INSTALL_DIR "placeholder\${PRODUCTNAME}"
InstallDir "${PLACEHOLDER_INSTALL_DIR}"

VIProductVersion "${VERSIONWITHBUILD}"
VIAddVersionKey "ProductName" "${PRODUCTNAME}"
VIAddVersionKey "FileDescription" "${PRODUCTNAME}"
VIAddVersionKey "LegalCopyright" "${COPYRIGHT}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"

; Uninstaller signing command
!if "${UNINSTALLERSIGNCOMMAND}" != ""
  !uninstfinalize '${UNINSTALLERSIGNCOMMAND}'
!endif

; Handle install mode, `perUser`, `perMachine` or `both`
!if "${INSTALLMODE}" == "perMachine"
  RequestExecutionLevel admin
!endif

!if "${INSTALLMODE}" == "currentUser"
  RequestExecutionLevel user
!endif

!if "${INSTALLMODE}" == "both"
  !define MULTIUSER_MUI
  !define MULTIUSER_INSTALLMODE_INSTDIR "${PRODUCTNAME}"
  !define MULTIUSER_INSTALLMODE_COMMANDLINE
  !if "${ARCH}" == "x64"
    !define MULTIUSER_USE_PROGRAMFILES64
  !else if "${ARCH}" == "arm64"
    !define MULTIUSER_USE_PROGRAMFILES64
  !endif
  !define MULTIUSER_INSTALLMODE_DEFAULT_REGISTRY_KEY "${UNINSTKEY}"
  !define MULTIUSER_INSTALLMODE_DEFAULT_REGISTRY_VALUENAME "CurrentUser"
  !define MULTIUSER_INSTALLMODEPAGE_SHOWUSERNAME
  !define MULTIUSER_INSTALLMODE_FUNCTION SetMultiUserInstallLocation
  !define MULTIUSER_EXECUTIONLEVEL Highest
  !include MultiUser.nsh
!endif

; Installer icon, unless an installer hook already defined one
!if "${INSTALLERICON}" != ""
  !ifndef MUI_ICON
    !define MUI_ICON "${INSTALLERICON}"
  !endif
!endif

; Installer sidebar image
!if "${SIDEBARIMAGE}" != ""
  !define MUI_WELCOMEFINISHPAGE_BITMAP "${SIDEBARIMAGE}"
!endif

; Enable header images for installer and uninstaller pages when either image is configured.
!if "${HEADERIMAGE}" != ""
  !define MUI_HEADERIMAGE
!else if "${UNINSTALLERHEADERIMAGE}" != ""
  !define MUI_HEADERIMAGE
!endif

; Installer header image
!if "${HEADERIMAGE}" != ""
  !define MUI_HEADERIMAGE_BITMAP "${HEADERIMAGE}"
!endif

; Uninstaller header image
!if "${UNINSTALLERHEADERIMAGE}" != ""
  !define MUI_HEADERIMAGE_UNBITMAP "${UNINSTALLERHEADERIMAGE}"
!endif

; Uninstaller icon, unless an installer hook already defined one
!if "${UNINSTALLERICON}" != ""
  !ifndef MUI_UNICON
    !define MUI_UNICON "${UNINSTALLERICON}"
  !endif
!endif

; Define registry key to store installer language
!define MUI_LANGDLL_REGISTRY_ROOT "HKCU"
!define MUI_LANGDLL_REGISTRY_KEY "${MANUPRODUCTKEY}"
!define MUI_LANGDLL_REGISTRY_VALUENAME "Installer Language"

; Installer pages, must be ordered as they appear
; 1. Welcome Page
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
!insertmacro MUI_PAGE_WELCOME

; 2. License Page (if defined)
!if "${LICENSE}" != ""
  !define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
  !insertmacro MUI_PAGE_LICENSE "${LICENSE}"
!endif

; 3. Install mode (if it is set to `both`)
!if "${INSTALLMODE}" == "both"
  !define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
  !insertmacro MULTIUSER_PAGE_INSTALLMODE
!endif

; 4. Custom page to ask user if he wants to reinstall/uninstall
;    only if a previous installation was detected
!include "pages\reinstall.nsh"
; Direct overwrite install enabled: skip Already Installed / Uninstall prompt
; Page custom PageReinstall PageLeaveReinstall

; 5. Choose install directory page
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
!insertmacro MUI_PAGE_DIRECTORY

; 5b. Choose optional components page
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
!insertmacro MUI_PAGE_COMPONENTS

; 6. Start menu shortcut page
!if "${STARTMENUFOLDER}" != ""
  !define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
  !define MUI_STARTMENUPAGE_DEFAULTFOLDER "${STARTMENUFOLDER}"
!else
  !define MUI_PAGE_CUSTOMFUNCTION_PRE Skip
!endif
!insertmacro MUI_PAGE_STARTMENU Application $AppStartMenuFolder

; 7. Installation page
!insertmacro MUI_PAGE_INSTFILES

; 8. Finish page
;
; Don't auto jump to finish page after installation page,
; because the installation page has useful info that can be used debug any issues with the installer.
!define MUI_FINISHPAGE_NOAUTOCLOSE
; Use show readme button in the finish page as a button create a desktop shortcut
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "$(createDesktop)"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION CreateOrUpdateDesktopShortcut
; Show run app after installation.
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION RunMainBinary
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
; Allow hooks to `!undef` or redefine the finish page defines above
!ifmacrodef NSIS_HOOK_PREFINISHPAGE
  !insertmacro NSIS_HOOK_PREFINISHPAGE
!endif
!insertmacro MUI_PAGE_FINISH

Function RunMainBinary
  nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" ""
FunctionEnd

; Uninstaller Pages
; 1. Confirm uninstall page
!include "pages\uninstall-confirm.nsh"
!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.ConfirmShow
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE un.ConfirmLeave
!define MUI_PAGE_CUSTOMFUNCTION_PRE un.SkipIfPassive
!insertmacro MUI_UNPAGE_CONFIRM

; 2. Uninstalling Page
!insertmacro MUI_UNPAGE_INSTFILES

;Languages
; PageReinstall reads the misspelled `choowHowToInstall` as a fallback, and makensis warns
; about a language string that is read but never set, so default it to an empty string for
; every language. This runs before the language files are included, so a custom language
; file that only defines the old spelling overrides the default and the fallback shows its
; text. `0` as the language id means the language inserted right above.
; TODO: remove the `choowHowToInstall` fallback in a future major version
{{#each languages}}
!insertmacro MUI_LANGUAGE "{{this}}"
LangString choowHowToInstall 0 ""
{{/each}}
!insertmacro MUI_RESERVEFILE_LANGDLL
{{#each language_files}}
  !include "{{this}}"
{{/each}}

; Component selector labels & descriptions (SimpChinese & English)
LangString SEC_CORE_NAME ${LANG_SIMPCHINESE} "MarkLite"
LangString SEC_CORE_NAME ${LANG_ENGLISH} "MarkLite"
LangString SEC_CORE_DESC ${LANG_SIMPCHINESE} "MarkLite 主程序核心文件与资源组件（必选）。"
LangString SEC_CORE_DESC ${LANG_ENGLISH} "Core MarkLite application files and resources (required)."

LangString SEC_CONTEXT_NAME ${LANG_SIMPCHINESE} "资源管理器右键菜单"
LangString SEC_CONTEXT_NAME ${LANG_ENGLISH} "Explorer Context Menu"
LangString SEC_CONTEXT_DESC ${LANG_SIMPCHINESE} "在文档的右键菜单中加入“使用 MarkLite 打开”，在文件夹的右键菜单中加入“在 MarkLite 中打开”。之后可以在 MarkLite 的设置中关闭。"
LangString SEC_CONTEXT_DESC ${LANG_ENGLISH} "Add 'Open with MarkLite' to document and folder context menus in File Explorer. You can disable this later in MarkLite Settings."

LangString SEC_ASSOC_NAME ${LANG_SIMPCHINESE} "关联文件类型"
LangString SEC_ASSOC_NAME ${LANG_ENGLISH} "Associate File Types"
LangString SEC_ASSOC_DESC ${LANG_SIMPCHINESE} "将 Markdown、Word、表格、PDF、EPUB、待办、日记、配置与图片等文件类型关联到 MarkLite，并在资源管理器中显示专属文档图标与预览。"
LangString SEC_ASSOC_DESC ${LANG_ENGLISH} "Associate Markdown, Word, Spreadsheet, PDF, EPUB, Todo, Diary, Config, and Image file types with MarkLite, including custom icons and Explorer Preview Pane."

Function .onInit
  ${GetParameters} $InstallerArgs
  ${GetOptions} $InstallerArgs "/P" $PassiveMode
  ${IfNot} ${Errors}
    StrCpy $PassiveMode 1
  ${EndIf}

  ${GetOptions} $InstallerArgs "/NS" $NoShortcutMode
  ${IfNot} ${Errors}
    StrCpy $NoShortcutMode 1
  ${EndIf}

  ${GetOptions} $InstallerArgs "/UPDATE" $UpdateMode
  ${IfNot} ${Errors}
    StrCpy $UpdateMode 1
  ${EndIf}

  !if "${DISPLAYLANGUAGESELECTOR}" == "true"
    !insertmacro MUI_LANGDLL_DISPLAY
  !endif

  !insertmacro SetContext

  ${If} $INSTDIR != "${PLACEHOLDER_INSTALL_DIR}"
    ; Remember the install dir passed with `/D=`,
    ; `MULTIUSER_INIT` overwrites $INSTDIR when install mode is `both`
    StrCpy $CmdLineInstallDir $INSTDIR
  ${Else}
    ; Set default install location
    !if "${INSTALLMODE}" == "perMachine"
      ${If} ${RunningX64}
        !if "${ARCH}" == "x64"
          StrCpy $INSTDIR "$PROGRAMFILES64\${PRODUCTNAME}"
        !else if "${ARCH}" == "arm64"
          StrCpy $INSTDIR "$PROGRAMFILES64\${PRODUCTNAME}"
        !else
          StrCpy $INSTDIR "$PROGRAMFILES32\${PRODUCTNAME}"
        !endif
      ${Else}
        StrCpy $INSTDIR "$PROGRAMFILES\${PRODUCTNAME}"
      ${EndIf}
    !else if "${INSTALLMODE}" == "currentUser"
      StrCpy $INSTDIR "$LOCALAPPDATA\${PRODUCTNAME}"
    !endif

    Call RestorePreviousInstallLocation
  ${EndIf}


  !if "${INSTALLMODE}" == "both"
    !insertmacro MULTIUSER_INIT
  !endif

  ; Abort downgrades if they are disabled, in the modes that skip the reinstall page choice:
  ; silent, passive and update
  !if "${ALLOWDOWNGRADES}" == "false"
  ${If} ${Silent}
  ${OrIf} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
    ; Compare with the same installation the reinstall page would: a WiX one first
    Call FindWixInstall
    ${If} $WixSearchResult != ""
      ReadRegStr $ExistingVersion HKLM "$WixSearchResult" "DisplayVersion"
    ${Else}
      ReadRegStr $ExistingVersion SHCTX "${UNINSTKEY}" "DisplayVersion"
    ${EndIf}
    nsis_tauri_utils::SemverCompare "${VERSION}" $ExistingVersion
    Pop $VersionCompareResult
    ; If downgrading
    ${If} $VersionCompareResult = -1
      ${If} ${Silent}
        !insertmacro WriteErrorToConsole "$(silentDowngrades)"
      ${Else}
        MessageBox MB_ICONSTOP "$(silentDowngrades)"
      ${EndIf}
      Abort
    ${EndIf}
  ${EndIf}
  !endif
FunctionEnd

; Sections run in the order they are declared,
; so this has to stay above `Section Install`
!include "webview2.nsh"

; Size of the installation in KB and the amount of files and directories
; it contains, only the size is used but `${GetSize}` needs all three
Var InstalledSize
Var InstalledFileCount
Var InstalledDirCount
Var FileTypeIcon

!macro RESOLVE_FILETYPE_ICON EXT
  StrCpy $FileTypeIcon "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  ${If} "${EXT}" == "md"
  ${OrIf} "${EXT}" == "markdown"
    StrCpy $FileTypeIcon "$\"$INSTDIR\icons\filetypes\filetype-markdown.ico$\",0"
  ${ElseIf} "${EXT}" == "docx"
    StrCpy $FileTypeIcon "$\"$INSTDIR\icons\filetypes\filetype-docx.ico$\",0"
  ${ElseIf} "${EXT}" == "xlsx"
  ${OrIf} "${EXT}" == "csv"
  ${OrIf} "${EXT}" == "tsv"
    StrCpy $FileTypeIcon "$\"$INSTDIR\icons\filetypes\filetype-sheet.ico$\",0"
  ${ElseIf} "${EXT}" == "pdf"
    StrCpy $FileTypeIcon "$\"$INSTDIR\icons\filetypes\filetype-pdf.ico$\",0"
  ${ElseIf} "${EXT}" == "epub"
    StrCpy $FileTypeIcon "$\"$INSTDIR\icons\filetypes\filetype-epub.ico$\",0"
  ${ElseIf} "${EXT}" == "txt"
  ${OrIf} "${EXT}" == "log"
    StrCpy $FileTypeIcon "$\"$INSTDIR\icons\filetypes\filetype-text.ico$\",0"
  ${ElseIf} "${EXT}" == "json"
  ${OrIf} "${EXT}" == "yaml"
  ${OrIf} "${EXT}" == "yml"
  ${OrIf} "${EXT}" == "toml"
  ${OrIf} "${EXT}" == "ini"
    StrCpy $FileTypeIcon "$\"$INSTDIR\icons\filetypes\filetype-config.ico$\",0"
  ${ElseIf} "${EXT}" == "ico"
    StrCpy $FileTypeIcon "%1"
  ${ElseIf} "${EXT}" == "png"
  ${OrIf} "${EXT}" == "jpg"
  ${OrIf} "${EXT}" == "jpeg"
  ${OrIf} "${EXT}" == "webp"
  ${OrIf} "${EXT}" == "gif"
  ${OrIf} "${EXT}" == "bmp"
  ${OrIf} "${EXT}" == "svg"
  ${OrIf} "${EXT}" == "avif"
    StrCpy $FileTypeIcon "$\"$INSTDIR\icons\filetypes\filetype-image.ico$\",0"
  ${ElseIf} "${EXT}" == "todo"
    StrCpy $FileTypeIcon "$\"$INSTDIR\icons\filetypes\filetype-todo.ico$\",0"
  ${ElseIf} "${EXT}" == "diary"
    StrCpy $FileTypeIcon "$\"$INSTDIR\icons\filetypes\filetype-diary.ico$\",0"
  ${ElseIf} "${EXT}" == "dxf"
    StrCpy $FileTypeIcon "$\"$INSTDIR\icons\filetypes\filetype-dxf.ico$\",0"
  ${ElseIf} "${EXT}" == "har"
    StrCpy $FileTypeIcon "$\"$INSTDIR\icons\filetypes\filetype-har.ico$\",0"
  ${ElseIf} "${EXT}" == "apk"
    StrCpy $FileTypeIcon "$\"$INSTDIR\icons\filetypes\filetype-apk.ico$\",0"
  ${ElseIf} "${EXT}" == "ipa"
    StrCpy $FileTypeIcon "$\"$INSTDIR\icons\filetypes\filetype-ipa.ico$\",0"
  ${EndIf}
!macroend

!macro REGISTER_MARKLITE_PROGID PROGID DESC ICONSPEC
  WriteRegStr HKCU "Software\Classes\${PROGID}" "" "${DESC}"
  WriteRegStr HKCU "Software\Classes\${PROGID}\DefaultIcon" "" "${ICONSPEC}"
  WriteRegStr HKCU "Software\Classes\${PROGID}\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
!macroend

!macro REGISTER_MARKLITE_EXT EXT PROGID
  WriteRegStr HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe\SupportedTypes" "${EXT}" ""
  WriteRegStr HKCU "Software\Classes\${EXT}\OpenWithProgids" "${PROGID}" ""
  DeleteRegValue HKCU "Software\Classes\${EXT}\OpenWithProgids" "MarkLite.Document"
  WriteRegStr HKCU "Software\${PRODUCTNAME}\Capabilities\FileAssociations" "${EXT}" "${PROGID}"
!macroend

Section "$(SEC_CORE_NAME)" SecCore
  SectionIn RO
  SetOutPath $INSTDIR

  !ifmacrodef NSIS_HOOK_PREINSTALL
    !insertmacro NSIS_HOOK_PREINSTALL
  !endif

  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"

  ; Copy main executable
  File "${MAINBINARYSRCPATH}"

  ; Copy per-file-type Windows Explorer document icons
  CreateDirectory "$INSTDIR\icons\filetypes"
  SetOutPath "$INSTDIR\icons\filetypes"
  File /nonfatal "${TAURIDIR}\icons\filetypes\*.ico"
  SetOutPath $INSTDIR

  ; Release idle Windows Preview Handler host if overwriting existing marklite_preview.dll
  ${If} ${FileExists} "$INSTDIR\marklite_preview.dll"
    nsExec::ExecToStack 'cmd.exe /c taskkill /F /IM prevhost.exe >nul 2>&1'
    Pop $0
    Pop $1
  ${EndIf}
  ; Copy Windows File Explorer Preview Handler COM DLL (if built for Windows release)
  File /nonfatal "${TAURIDIR}\windows\marklite_preview.dll"

  ; Copy resources
  {{#each resources_dirs}}
    CreateDirectory "$INSTDIR\\{{this}}"
  {{/each}}
  {{#each resources}}
    File /a "/oname={{this.[1]}}" "{{no-escape @key}}"
  {{/each}}

  ; Copy external binaries
  {{#each binaries}}
    File /a "/oname={{this}}" "{{no-escape @key}}"
  {{/each}}

  ; Register deep links
  {{#each deep_link_protocols as |protocol| ~}}
    WriteRegStr SHCTX "Software\Classes\\{{protocol}}" "URL Protocol" ""
    WriteRegStr SHCTX "Software\Classes\\{{protocol}}" "" "URL:${BUNDLEID} protocol"
    WriteRegStr SHCTX "Software\Classes\\{{protocol}}\DefaultIcon" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
    WriteRegStr SHCTX "Software\Classes\\{{protocol}}\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  {{/each}}

  ; Create uninstaller
  WriteUninstaller "$INSTDIR\uninstall.exe"

  ; Save $INSTDIR in registry for future installations
  WriteRegStr SHCTX "${MANUPRODUCTKEY}" "" $INSTDIR

  !if "${INSTALLMODE}" == "both"
    ; Save install mode to be selected by default for the next installation such as updating
    ; or when uninstalling
    WriteRegStr SHCTX "${UNINSTKEY}" $MultiUser.InstallMode 1
  !endif

  ; Remove old main binary if it doesn't match new main binary name
  ReadRegStr $OldMainBinaryName SHCTX "${UNINSTKEY}" "MainBinaryName"
  ${If} $OldMainBinaryName != ""
  ${AndIf} $OldMainBinaryName != "${MAINBINARYNAME}.exe"
    Delete "$INSTDIR\$OldMainBinaryName"
  ${EndIf}

  ; Save current MAINBINARYNAME for future updates
  WriteRegStr SHCTX "${UNINSTKEY}" "MainBinaryName" "${MAINBINARYNAME}.exe"

  ; Registry information for add/remove programs
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayIcon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\""
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr SHCTX "${UNINSTKEY}" "Publisher" "${MANUFACTURER}"
  WriteRegStr SHCTX "${UNINSTKEY}" "InstallLocation" "$\"$INSTDIR$\""
  WriteRegStr SHCTX "${UNINSTKEY}" "UninstallString" "$\"$INSTDIR\uninstall.exe$\""
  WriteRegDWORD SHCTX "${UNINSTKEY}" "NoModify" "1"
  WriteRegDWORD SHCTX "${UNINSTKEY}" "NoRepair" "1"

  ${GetSize} "$INSTDIR" "/M=uninstall.exe /S=0K /G=0" $InstalledSize $InstalledFileCount $InstalledDirCount
  IntOp $InstalledSize $InstalledSize + ${ESTIMATEDSIZE}
  IntFmt $InstalledSize "0x%08X" $InstalledSize
  WriteRegDWORD SHCTX "${UNINSTKEY}" "EstimatedSize" "$InstalledSize"

  !if "${HOMEPAGE}" != ""
    WriteRegStr SHCTX "${UNINSTKEY}" "URLInfoAbout" "${HOMEPAGE}"
    WriteRegStr SHCTX "${UNINSTKEY}" "URLUpdateInfo" "${HOMEPAGE}"
    WriteRegStr SHCTX "${UNINSTKEY}" "HelpLink" "${HOMEPAGE}"
  !endif

  ; Create start menu shortcut
  !insertmacro MUI_STARTMENU_WRITE_BEGIN Application
    Call CreateOrUpdateStartMenuShortcut
  !insertmacro MUI_STARTMENU_WRITE_END

  ; Create desktop shortcut for silent and passive installers
  ; because finish page will be skipped
  ${If} $PassiveMode = 1
  ${OrIf} ${Silent}
    Call CreateOrUpdateDesktopShortcut
  ${EndIf}

  !ifmacrodef NSIS_HOOK_POSTINSTALL
    !insertmacro NSIS_HOOK_POSTINSTALL
  !endif

  WriteRegStr HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe" "FriendlyAppName" "${PRODUCTNAME}"
  WriteRegStr HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
SectionEnd

Section "$(SEC_CONTEXT_NAME)" SecContextMenu
  ; Register Explorer right-click context menu for common documents ("使用 MarkLite 打开")
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.md\shell\MarkLite" "" "使用 MarkLite 打开"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.md\shell\MarkLite" "Icon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.md\shell\MarkLite\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.markdown\shell\MarkLite" "" "使用 MarkLite 打开"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.markdown\shell\MarkLite" "Icon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.markdown\shell\MarkLite\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.docx\shell\MarkLite" "" "使用 MarkLite 打开"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.docx\shell\MarkLite" "Icon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.docx\shell\MarkLite\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\MarkLite" "" "使用 MarkLite 打开"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\MarkLite" "Icon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\MarkLite\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.todo\shell\MarkLite" "" "使用 MarkLite 打开"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.todo\shell\MarkLite" "Icon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.todo\shell\MarkLite\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.diary\shell\MarkLite" "" "使用 MarkLite 打开"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.diary\shell\MarkLite" "Icon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.diary\shell\MarkLite\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.daily\shell\MarkLite" "" "使用 MarkLite 打开"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.daily\shell\MarkLite" "Icon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.daily\shell\MarkLite\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.launch\shell\MarkLite" "" "使用 MarkLite 打开"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.launch\shell\MarkLite" "Icon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.launch\shell\MarkLite\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""

  ; Register Explorer folder & folder-background right-click context menu ("在 MarkLite 中打开")
  WriteRegStr HKCU "Software\Classes\Directory\shell\MarkLite" "" "在 MarkLite 中打开"
  WriteRegStr HKCU "Software\Classes\Directory\shell\MarkLite" "Icon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr HKCU "Software\Classes\Directory\shell\MarkLite\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\MarkLite" "" "在 MarkLite 中打开"
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\MarkLite" "Icon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\MarkLite\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%V$\""
SectionEnd

Section "$(SEC_ASSOC_NAME)" SecFileAssoc
  ; Create file associations with distinct per-file-type document icons
  {{#each file_associations as |association| ~}}
    {{#each association.ext as |ext| ~}}
      {{#with (association-description association.description ext) as |description| ~}}
         !insertmacro RESOLVE_FILETYPE_ICON "{{ext}}"
         !insertmacro APP_ASSOCIATE "{{ext}}" "{{or association.name ext}}" "{{description}}" "$FileTypeIcon" "Open with ${PRODUCTNAME}" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
      {{/with}}
    {{/each}}
  {{/each}}

  ; Register dedicated ProgID per file type so Explorer displays distinct document icons
  !insertmacro REGISTER_MARKLITE_PROGID "MarkLite.Markdown" "MarkLite Markdown 文档" "$\"$INSTDIR\icons\filetypes\filetype-markdown.ico$\",0"
  !insertmacro REGISTER_MARKLITE_PROGID "MarkLite.Word" "MarkLite Word 文档" "$\"$INSTDIR\icons\filetypes\filetype-docx.ico$\",0"
  !insertmacro REGISTER_MARKLITE_PROGID "MarkLite.Spreadsheet" "MarkLite 表格文档" "$\"$INSTDIR\icons\filetypes\filetype-sheet.ico$\",0"
  !insertmacro REGISTER_MARKLITE_PROGID "MarkLite.PDF" "MarkLite PDF 文档" "$\"$INSTDIR\icons\filetypes\filetype-pdf.ico$\",0"
  !insertmacro REGISTER_MARKLITE_PROGID "MarkLite.EPUB" "MarkLite EPUB 电子书" "$\"$INSTDIR\icons\filetypes\filetype-epub.ico$\",0"
  !insertmacro REGISTER_MARKLITE_PROGID "MarkLite.Text" "MarkLite 纯文本文档" "$\"$INSTDIR\icons\filetypes\filetype-text.ico$\",0"
  !insertmacro REGISTER_MARKLITE_PROGID "MarkLite.Config" "MarkLite 配置文件" "$\"$INSTDIR\icons\filetypes\filetype-config.ico$\",0"
  !insertmacro REGISTER_MARKLITE_PROGID "MarkLite.Image" "MarkLite 图片文件" "$\"$INSTDIR\icons\filetypes\filetype-image.ico$\",0"
  !insertmacro REGISTER_MARKLITE_PROGID "MarkLite.Icon" "MarkLite 图标文件" "%1"
  !insertmacro REGISTER_MARKLITE_PROGID "MarkLite.Todo" "MarkLite 待办清单" "$\"$INSTDIR\icons\filetypes\filetype-todo.ico$\",0"
  !insertmacro REGISTER_MARKLITE_PROGID "MarkLite.Diary" "MarkLite 日记文档" "$\"$INSTDIR\icons\filetypes\filetype-diary.ico$\",0"
  !insertmacro REGISTER_MARKLITE_PROGID "MarkLite.DXF" "MarkLite CAD 图纸" "$\"$INSTDIR\icons\filetypes\filetype-dxf.ico$\",0"
  !insertmacro REGISTER_MARKLITE_PROGID "MarkLite.HAR" "MarkLite 网络抓包日志" "$\"$INSTDIR\icons\filetypes\filetype-har.ico$\",0"
  !insertmacro REGISTER_MARKLITE_PROGID "MarkLite.APK" "MarkLite Android 安装包" "$\"$INSTDIR\icons\filetypes\filetype-apk.ico$\",0"
  !insertmacro REGISTER_MARKLITE_PROGID "MarkLite.IPA" "MarkLite iOS 安装包" "$\"$INSTDIR\icons\filetypes\filetype-ipa.ico$\",0"
  ; Keep legacy MarkLite.Document pointing to a clean document icon rather than the app icon
  !insertmacro REGISTER_MARKLITE_PROGID "MarkLite.Document" "MarkLite 文档" "$\"$INSTDIR\icons\filetypes\filetype-markdown.ico$\",0"

  WriteRegStr HKCU "Software\${PRODUCTNAME}\Capabilities" "ApplicationName" "${PRODUCTNAME}"
  WriteRegStr HKCU "Software\${PRODUCTNAME}\Capabilities" "ApplicationDescription" "极简轻量全能文档编辑器（支持 Markdown / Word / 表格 / EPUB / PDF / 配置与图片）"

  !insertmacro REGISTER_MARKLITE_EXT ".md" "MarkLite.Markdown"
  !insertmacro REGISTER_MARKLITE_EXT ".markdown" "MarkLite.Markdown"
  !insertmacro REGISTER_MARKLITE_EXT ".docx" "MarkLite.Word"
  !insertmacro REGISTER_MARKLITE_EXT ".xlsx" "MarkLite.Spreadsheet"
  !insertmacro REGISTER_MARKLITE_EXT ".csv" "MarkLite.Spreadsheet"
  !insertmacro REGISTER_MARKLITE_EXT ".tsv" "MarkLite.Spreadsheet"
  !insertmacro REGISTER_MARKLITE_EXT ".pdf" "MarkLite.PDF"
  !insertmacro REGISTER_MARKLITE_EXT ".epub" "MarkLite.EPUB"
  !insertmacro REGISTER_MARKLITE_EXT ".txt" "MarkLite.Text"
  !insertmacro REGISTER_MARKLITE_EXT ".log" "MarkLite.Text"
  !insertmacro REGISTER_MARKLITE_EXT ".json" "MarkLite.Config"
  !insertmacro REGISTER_MARKLITE_EXT ".yaml" "MarkLite.Config"
  !insertmacro REGISTER_MARKLITE_EXT ".yml" "MarkLite.Config"
  !insertmacro REGISTER_MARKLITE_EXT ".toml" "MarkLite.Config"
  !insertmacro REGISTER_MARKLITE_EXT ".ini" "MarkLite.Config"
  !insertmacro REGISTER_MARKLITE_EXT ".png" "MarkLite.Image"
  !insertmacro REGISTER_MARKLITE_EXT ".jpg" "MarkLite.Image"
  !insertmacro REGISTER_MARKLITE_EXT ".jpeg" "MarkLite.Image"
  !insertmacro REGISTER_MARKLITE_EXT ".webp" "MarkLite.Image"
  !insertmacro REGISTER_MARKLITE_EXT ".gif" "MarkLite.Image"
  !insertmacro REGISTER_MARKLITE_EXT ".bmp" "MarkLite.Image"
  !insertmacro REGISTER_MARKLITE_EXT ".svg" "MarkLite.Image"
  !insertmacro REGISTER_MARKLITE_EXT ".avif" "MarkLite.Image"
  !insertmacro REGISTER_MARKLITE_EXT ".ico" "MarkLite.Icon"
  !insertmacro REGISTER_MARKLITE_EXT ".todo" "MarkLite.Todo"
  !insertmacro REGISTER_MARKLITE_EXT ".diary" "MarkLite.Diary"
  !insertmacro REGISTER_MARKLITE_EXT ".dxf" "MarkLite.DXF"
  !insertmacro REGISTER_MARKLITE_EXT ".har" "MarkLite.HAR"
  !insertmacro REGISTER_MARKLITE_EXT ".apk" "MarkLite.APK"
  !insertmacro REGISTER_MARKLITE_EXT ".ipa" "MarkLite.IPA"

  WriteRegStr HKCU "Software\RegisteredApplications" "${PRODUCTNAME}" "Software\${PRODUCTNAME}\Capabilities"

  ; Register MarkLite Windows Explorer Preview Pane Handler (HKCU, Low-IL prevhost.exe surrogate)
  ${If} ${FileExists} "$INSTDIR\marklite_preview.dll"
    WriteRegStr HKCU "Software\Classes\CLSID\{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}" "" "MarkLite Preview Handler"
    WriteRegStr HKCU "Software\Classes\CLSID\{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}" "DisplayName" "MarkLite 极简预览"
    WriteRegStr HKCU "Software\Classes\CLSID\{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}" "AppID" "{6d2b5079-2f0b-48dd-ab7f-97cec514d30b}"
    WriteRegDWORD HKCU "Software\Classes\CLSID\{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}" "DisableLowILProcessIsolation" 0
    WriteRegStr HKCU "Software\Classes\CLSID\{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}\InprocServer32" "" "$INSTDIR\marklite_preview.dll"
    WriteRegStr HKCU "Software\Classes\CLSID\{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}\InprocServer32" "ThreadingModel" "Apartment"
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\PreviewHandlers" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}" "MarkLite Preview Handler"

    ; Default recommended preview pane formats (can be toggled individually or restored in MarkLite Settings)
    WriteRegStr HKCU "Software\Classes\.md\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    WriteRegStr HKCU "Software\Classes\.markdown\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    WriteRegStr HKCU "Software\Classes\.png\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    WriteRegStr HKCU "Software\Classes\.jpg\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    WriteRegStr HKCU "Software\Classes\.jpeg\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    WriteRegStr HKCU "Software\Classes\.gif\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    WriteRegStr HKCU "Software\Classes\.bmp\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    WriteRegStr HKCU "Software\Classes\.ico\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    WriteRegStr HKCU "Software\Classes\.json\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    WriteRegStr HKCU "Software\Classes\.yaml\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    WriteRegStr HKCU "Software\Classes\.yml\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    WriteRegStr HKCU "Software\Classes\.toml\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    WriteRegStr HKCU "Software\Classes\.ini\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    WriteRegStr HKCU "Software\Classes\.log\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    WriteRegStr HKCU "Software\Classes\.csv\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    WriteRegStr HKCU "Software\Classes\.tsv\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
  ${EndIf}

  ; Notify Windows Shell so Explorer refreshes all per-file-type icons immediately
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

Section -PostInstall
  ; Notify Windows Shell even if only context menu or core was changed
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'

  ; Auto close this page for passive mode
  ${If} $PassiveMode = 1
    SetAutoClose true
  ${EndIf}
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecCore} $(SEC_CORE_DESC)
  !insertmacro MUI_DESCRIPTION_TEXT ${SecContextMenu} $(SEC_CONTEXT_DESC)
  !insertmacro MUI_DESCRIPTION_TEXT ${SecFileAssoc} $(SEC_ASSOC_DESC)
!insertmacro MUI_FUNCTION_DESCRIPTION_END

; Arguments passed with the `/ARGS` flag,
; forwarded to the app when it is started by the installer
Var LaunchArgs

Function .onInstSuccess
  ; Check for `/R` flag only in silent and passive installers because
  ; GUI installer has a toggle for the user to (re)start the app
  ${If} $PassiveMode = 1
  ${OrIf} ${Silent}
    ${GetParameters} $InstallerArgs
    ${GetOptions} $InstallerArgs "/R" $LaunchArgs
    ${IfNot} ${Errors}
      ${GetOptions} $InstallerArgs "/ARGS" $LaunchArgs
      nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" "$LaunchArgs"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function un.onInit
  !insertmacro SetContext

  !if "${INSTALLMODE}" == "both"
    !insertmacro MULTIUSER_UNINIT
  !endif

  !insertmacro MUI_UNGETLANGUAGE

  ${un.GetParameters} $InstallerArgs
  ${GetOptions} $InstallerArgs "/P" $PassiveMode
  ${IfNot} ${Errors}
    StrCpy $PassiveMode 1
  ${EndIf}

  ${GetOptions} $InstallerArgs "/UPDATE" $UpdateMode
  ${IfNot} ${Errors}
    StrCpy $UpdateMode 1
  ${EndIf}

  ; Delete app data without user interaction (e.g. in silent or passive mode),
  ; also pre-checks the `Delete app data` check box in interactive mode
  ${GetOptions} $InstallerArgs "/DELETEAPPDATA" $DeleteAppDataCheckboxState
  ${IfNot} ${Errors}
    StrCpy $DeleteAppDataCheckboxState 1
  ${EndIf}
FunctionEnd

{{#if deep_link_protocols}}
; Command a deep link protocol is registered to open,
; used to check whether the protocol belongs to this app
Var DeepLinkCommand
{{/if}}

Section Uninstall

  !ifmacrodef NSIS_HOOK_PREUNINSTALL
    !insertmacro NSIS_HOOK_PREUNINSTALL
  !endif

  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"

  ; Delete the app directory and its content from disk
  ; Copy main executable
  Delete "$INSTDIR\${MAINBINARYNAME}.exe"
  Delete "$INSTDIR\icons\filetypes\*.ico"
  RMDir "$INSTDIR\icons\filetypes"
  RMDir "$INSTDIR\icons"

  ${If} ${FileExists} "$INSTDIR\marklite_preview.dll"
    nsExec::ExecToStack 'cmd.exe /c taskkill /F /IM prevhost.exe >nul 2>&1'
    Pop $0
    Pop $1
    Delete /REBOOTOK "$INSTDIR\marklite_preview.dll"
  ${EndIf}

  ; Delete resources
  {{#each resources}}
    Delete "$INSTDIR\\{{this.[1]}}"
  {{/each}}

  ; Delete external binaries
  {{#each binaries}}
    Delete "$INSTDIR\\{{this}}"
  {{/each}}

  ; Delete app associations
  {{#each file_associations as |association| ~}}
    {{#each association.ext as |ext| ~}}
      !insertmacro APP_UNASSOCIATE "{{ext}}" "{{or association.name ext}}"
    {{/each}}
  {{/each}}

  ; Delete deep links
  {{#each deep_link_protocols as |protocol| ~}}
    ReadRegStr $DeepLinkCommand SHCTX "Software\Classes\\{{protocol}}\shell\open\command" ""
    ${If} $DeepLinkCommand == "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
      DeleteRegKey SHCTX "Software\Classes\\{{protocol}}"
    ${EndIf}
  {{/each}}


  ; Delete uninstaller
  Delete "$INSTDIR\uninstall.exe"

  {{#each resources_ancestors}}
  RMDir /REBOOTOK "$INSTDIR\\{{this}}"
  {{/each}}
  RMDir "$INSTDIR"

  ; Remove shortcuts if not updating
  ${If} $UpdateMode <> 1
    !insertmacro DeleteAppUserModelId

    ; Remove start menu shortcut
    !insertmacro MUI_STARTMENU_GETFOLDER Application $AppStartMenuFolder
    !insertmacro IsShortcutTarget "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $ShortcutTargetMatches
    ${If} $ShortcutTargetMatches = 1
      !insertmacro UnpinShortcut "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
      Delete "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
      RMDir "$SMPROGRAMS\$AppStartMenuFolder"
    ${EndIf}
    !insertmacro IsShortcutTarget "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $ShortcutTargetMatches
    ${If} $ShortcutTargetMatches = 1
      !insertmacro UnpinShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk"
      Delete "$SMPROGRAMS\${PRODUCTNAME}.lnk"
    ${EndIf}

    ; Remove desktop shortcuts
    !insertmacro IsShortcutTarget "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $ShortcutTargetMatches
    ${If} $ShortcutTargetMatches = 1
      !insertmacro UnpinShortcut "$DESKTOP\${PRODUCTNAME}.lnk"
      Delete "$DESKTOP\${PRODUCTNAME}.lnk"
    ${EndIf}

    DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.md\shell\MarkLite"
    DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.markdown\shell\MarkLite"
    DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.docx\shell\MarkLite"
    DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\MarkLite"
    DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.todo\shell\MarkLite"
    DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.diary\shell\MarkLite"
    DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.daily\shell\MarkLite"
    DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.launch\shell\MarkLite"
    DeleteRegKey HKCU "Software\Classes\Directory\shell\MarkLite"
    DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\MarkLite"
    DeleteRegKey HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe"
    DeleteRegKey HKCU "Software\Classes\MarkLite.Document"
    DeleteRegKey HKCU "Software\Classes\MarkLite.Markdown"
    DeleteRegKey HKCU "Software\Classes\MarkLite.Word"
    DeleteRegKey HKCU "Software\Classes\MarkLite.Spreadsheet"
    DeleteRegKey HKCU "Software\Classes\MarkLite.PDF"
    DeleteRegKey HKCU "Software\Classes\MarkLite.EPUB"
    DeleteRegKey HKCU "Software\Classes\MarkLite.Text"
    DeleteRegKey HKCU "Software\Classes\MarkLite.Config"
    DeleteRegKey HKCU "Software\Classes\MarkLite.Image"
    DeleteRegKey HKCU "Software\Classes\MarkLite.Icon"
    DeleteRegKey HKCU "Software\Classes\MarkLite.Todo"
    DeleteRegKey HKCU "Software\Classes\MarkLite.Diary"
    DeleteRegKey HKCU "Software\Classes\MarkLite.DXF"
    DeleteRegKey HKCU "Software\Classes\MarkLite.HAR"
    DeleteRegKey HKCU "Software\Classes\MarkLite.APK"
    DeleteRegKey HKCU "Software\Classes\MarkLite.IPA"
    !macro UNREGISTER_MARKLITE_EXT EXT PROGID
      DeleteRegValue HKCU "Software\Classes\${EXT}\OpenWithProgids" "${PROGID}"
      DeleteRegValue HKCU "Software\Classes\${EXT}\OpenWithProgids" "MarkLite.Document"
    !macroend
    !insertmacro UNREGISTER_MARKLITE_EXT ".md" "MarkLite.Markdown"
    !insertmacro UNREGISTER_MARKLITE_EXT ".markdown" "MarkLite.Markdown"
    !insertmacro UNREGISTER_MARKLITE_EXT ".docx" "MarkLite.Word"
    !insertmacro UNREGISTER_MARKLITE_EXT ".xlsx" "MarkLite.Spreadsheet"
    !insertmacro UNREGISTER_MARKLITE_EXT ".csv" "MarkLite.Spreadsheet"
    !insertmacro UNREGISTER_MARKLITE_EXT ".tsv" "MarkLite.Spreadsheet"
    !insertmacro UNREGISTER_MARKLITE_EXT ".pdf" "MarkLite.PDF"
    !insertmacro UNREGISTER_MARKLITE_EXT ".epub" "MarkLite.EPUB"
    !insertmacro UNREGISTER_MARKLITE_EXT ".txt" "MarkLite.Text"
    !insertmacro UNREGISTER_MARKLITE_EXT ".log" "MarkLite.Text"
    !insertmacro UNREGISTER_MARKLITE_EXT ".json" "MarkLite.Config"
    !insertmacro UNREGISTER_MARKLITE_EXT ".yaml" "MarkLite.Config"
    !insertmacro UNREGISTER_MARKLITE_EXT ".yml" "MarkLite.Config"
    !insertmacro UNREGISTER_MARKLITE_EXT ".toml" "MarkLite.Config"
    !insertmacro UNREGISTER_MARKLITE_EXT ".ini" "MarkLite.Config"
    !insertmacro UNREGISTER_MARKLITE_EXT ".png" "MarkLite.Image"
    !insertmacro UNREGISTER_MARKLITE_EXT ".jpg" "MarkLite.Image"
    !insertmacro UNREGISTER_MARKLITE_EXT ".jpeg" "MarkLite.Image"
    !insertmacro UNREGISTER_MARKLITE_EXT ".webp" "MarkLite.Image"
    !insertmacro UNREGISTER_MARKLITE_EXT ".gif" "MarkLite.Image"
    !insertmacro UNREGISTER_MARKLITE_EXT ".bmp" "MarkLite.Image"
    !insertmacro UNREGISTER_MARKLITE_EXT ".svg" "MarkLite.Image"
    !insertmacro UNREGISTER_MARKLITE_EXT ".avif" "MarkLite.Image"
    !insertmacro UNREGISTER_MARKLITE_EXT ".ico" "MarkLite.Icon"
    !insertmacro UNREGISTER_MARKLITE_EXT ".todo" "MarkLite.Todo"
    !insertmacro UNREGISTER_MARKLITE_EXT ".diary" "MarkLite.Diary"
    !insertmacro UNREGISTER_MARKLITE_EXT ".dxf" "MarkLite.DXF"
    !insertmacro UNREGISTER_MARKLITE_EXT ".har" "MarkLite.HAR"
    !insertmacro UNREGISTER_MARKLITE_EXT ".apk" "MarkLite.APK"
    !insertmacro UNREGISTER_MARKLITE_EXT ".ipa" "MarkLite.IPA"
    DeleteRegKey HKCU "Software\${PRODUCTNAME}\Capabilities"
    DeleteRegValue HKCU "Software\RegisteredApplications" "${PRODUCTNAME}"

    ; Cleanly unregister MarkLite Explorer Preview Handler (only remove keys pointing to MarkLite)
    DeleteRegKey HKCU "Software\Classes\CLSID\{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\PreviewHandlers" "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
    DeleteRegKey HKCU "Software\MarkLite\PreviewHandlerBackup"
    !macro RemoveMarkLitePreviewExt EXT
      ReadRegStr $0 HKCU "Software\Classes\${EXT}\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" ""
      ${If} $0 == "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}"
        DeleteRegKey HKCU "Software\Classes\${EXT}\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}"
      ${EndIf}
    !macroend
    !insertmacro RemoveMarkLitePreviewExt ".md"
    !insertmacro RemoveMarkLitePreviewExt ".markdown"
    !insertmacro RemoveMarkLitePreviewExt ".png"
    !insertmacro RemoveMarkLitePreviewExt ".jpg"
    !insertmacro RemoveMarkLitePreviewExt ".jpeg"
    !insertmacro RemoveMarkLitePreviewExt ".gif"
    !insertmacro RemoveMarkLitePreviewExt ".bmp"
    !insertmacro RemoveMarkLitePreviewExt ".ico"
    !insertmacro RemoveMarkLitePreviewExt ".json"
    !insertmacro RemoveMarkLitePreviewExt ".yaml"
    !insertmacro RemoveMarkLitePreviewExt ".yml"
    !insertmacro RemoveMarkLitePreviewExt ".toml"
    !insertmacro RemoveMarkLitePreviewExt ".ini"
    !insertmacro RemoveMarkLitePreviewExt ".log"
    !insertmacro RemoveMarkLitePreviewExt ".csv"
    !insertmacro RemoveMarkLitePreviewExt ".tsv"
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ${EndIf}

  ; Remove registry information for add/remove programs
  !if "${INSTALLMODE}" == "both"
    DeleteRegKey SHCTX "${UNINSTKEY}"
  !else if "${INSTALLMODE}" == "perMachine"
    DeleteRegKey HKLM "${UNINSTKEY}"
  !else
    DeleteRegKey HKCU "${UNINSTKEY}"
  !endif

  ; Removes the Autostart entry for ${PRODUCTNAME} from the HKCU Run key if it exists.
  ; This ensures the program does not launch automatically after uninstallation if it exists.
  ; If it doesn't exist, it does nothing.
  ; We do this when not updating (to preserve the registry value on updates)
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
  ${EndIf}

  ; Delete app data if the checkbox is selected
  ; and if not updating
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    ; Clear the install location $INSTDIR from registry
    DeleteRegKey SHCTX "${MANUPRODUCTKEY}"
    DeleteRegKey /ifempty SHCTX "${MANUKEY}"

    ; Clear the install language from registry
    DeleteRegValue HKCU "${MANUPRODUCTKEY}" "Installer Language"
    DeleteRegKey /ifempty HKCU "${MANUPRODUCTKEY}"
    DeleteRegKey /ifempty HKCU "${MANUKEY}"

    SetShellVarContext current
    RmDir /r "$APPDATA\${BUNDLEID}"
    RmDir /r "$LOCALAPPDATA\${BUNDLEID}"
  ${EndIf}

  !ifmacrodef NSIS_HOOK_POSTUNINSTALL
    !insertmacro NSIS_HOOK_POSTUNINSTALL
  !endif

  ; Auto close if passive mode or updating
  ${If} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
    SetAutoClose true
  ${EndIf}
SectionEnd

!if "${INSTALLMODE}" == "both"
Function SetMultiUserInstallLocation
  ; MultiUser defaults to the installer's Program Files folder. Use the app's
  ; architecture when a native x64 installer contains a 32-bit application.
  !if "${ARCH}" == "x86"
    ${If} $MultiUser.InstallMode == "AllUsers"
      StrCpy $INSTDIR "$PROGRAMFILES32\${PRODUCTNAME}"
    ${EndIf}
  !endif

  Call RestorePreviousInstallLocation
FunctionEnd
!endif

Function RestorePreviousInstallLocation
  ; Install dir passed with `/D=` takes precedence
  ${If} $CmdLineInstallDir != ""
    StrCpy $INSTDIR $CmdLineInstallDir
    Return
  ${EndIf}

  Call GetPreviousInstallLocation
  StrCmp $PreviousInstallDir "" +2 0
    StrCpy $INSTDIR $PreviousInstallDir
FunctionEnd

Function GetPreviousInstallLocation
  ; The registered uninstaller path does not depend on the publisher, which may
  ; have changed since the previous installation. Strip its surrounding quotes.
  ReadRegStr $PreviousInstallDir SHCTX "${UNINSTKEY}" "UninstallString"
  StrCpy $PreviousInstallDir $PreviousInstallDir -1 1
  ${GetParent} $PreviousInstallDir $PreviousInstallDir
FunctionEnd

Function Skip
  Abort
FunctionEnd

Function SkipIfPassive
  ${IfThen} $PassiveMode = 1  ${|} Abort ${|}
FunctionEnd
Function un.SkipIfPassive
  ${IfThen} $PassiveMode = 1  ${|} Abort ${|}
FunctionEnd
