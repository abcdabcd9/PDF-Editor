; 确保安装时始终自动放入「PDF编辑器」独立子文件夹，避免文件散落到所选目录根目录
!macro customInstallMode
  ; 保持默认用户级安装，同时让 Browse 选择任意目录时自动追加应用文件夹
!macroend

Function .onVerifyInstDir
  ; 如果用户手动选择了不包含「PDF编辑器」的根目录（如 D:\），自动追加 \PDF编辑器
  Push $0
  Push $1
  StrLen $0 "\PDF编辑器"
  StrCpy $1 $INSTDIR "" -$0
  StrCmp $1 "\PDF编辑器" +2 0
  StrCpy $INSTDIR "$INSTDIR\PDF编辑器"
  Pop $1
  Pop $0
FunctionEnd
