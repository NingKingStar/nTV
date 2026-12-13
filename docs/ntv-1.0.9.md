# nTV 1.0.9 · Windows x64

## 中文

- 自动换源会核对片名、年份、季数和集号。备用源缺集、集号不明确或播放地址不可用时，继续寻找其他匹配项，避免跳到第一集或最后一集。只有成功切换后才提示并恢复进度。
- 保留手动换源。资料不足以确认匹配时，自动切换会更保守。
- 配套服务端可在短时网络故障时使用过滤后的访客片单，并优先显示新结果。权限变化、拒绝访问和无效响应不会触发旧片单回退。封面工具可单独处理坏图。上述服务端改动需独立部署。

下载 `MoonTVPlus-1.0.9-Windows-x64-portable.zip`，核对 SHA-256，完整解压到新目录，关闭旧版后运行 `moontvplus.exe`。保留 `runtime` 和随包 DLL。程序未进行 Windows 代码签名。片源可用性取决于上游和网络，本次没有验证双人功能。

## English

- Automatic source switching checks title, year, season and episode. If the requested episode is missing, ambiguous or unusable, the player checks the next match. Progress and the success message are restored only after a successful switch.
- Manual selection remains available when there is too little information to confirm an automatic match.
- The companion server can reuse filtered guest listings during temporary outages and prefer fresh results. Access denials, permission changes and invalid responses invalidate fallback. Optional artwork tools isolate damaged images. Server changes require separate deployment.

Download the portable Windows x64 ZIP, verify its SHA-256, extract it into a new folder, close the old version and run `moontvplus.exe`. Keep the runtime folder and bundled DLLs. The executable is not Authenticode-signed. Source availability depends on the network and provider. Shared viewing was not tested for this release.
