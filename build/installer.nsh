; 确保安装时始终自动放入「PDF 工具箱」独立子文件夹，避免文件散落到所选目录根目录
!macro customInstallMode
!macroend

Function .onVerifyInstDir
  Push $0
  Push $1
  StrLen $0 "\PDF 工具箱"
  StrCpy $1 $INSTDIR "" -$0
  StrCmp $1 "\PDF 工具箱" +2 0
  StrCpy $INSTDIR "$INSTDIR\PDF 工具箱"
  Pop $1
  Pop $0
FunctionEnd
