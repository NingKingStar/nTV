# nTV 1.0.10 · Windows x64

## 中文

- [腾讯云直连下载](https://118.89.182.235/downloads/windows/packages/MoonTVPlus-1.0.10-Windows-x64-portable.zip) · [GitHub 下载](https://github.com/NingKingStar/nTV/releases/download/windows-nsh-v1.0.10/MoonTVPlus-1.0.10-Windows-x64-portable.zip) · [Windows 下载页](https://118.89.182.235/downloads/windows)
- 从 1.0.10 起，检查更新和下载安装包分别优先使用腾讯云。某一步遇到连接失败、文件不完整或校验不通过时，会尝试 GitHub。备用线路从头下载，避免混用两份文件。
- 应用验证更新清单的 Ed25519 签名，并核对版本、文件大小和 SHA-256。遇到磁盘写入错误、解压失败或同名安装目录时会停止，保留旧版本。
- 1.0.9 及更早版本的应用内安装仍依赖 GitHub。如果连接失败，请先通过腾讯云手动下载一次，完整解压到新目录，保留 `runtime` 和随附的 DLL。退出旧版后运行新版的 `moontvplus.exe`。
- 今后可在「设置 → 关于与快捷键 → 检查更新」中选择「安装新版到独立目录」。手动下载可用 `SHA256SUMS.txt` 核对 ZIP。此版本未做 Windows 代码签名。

## English

- [Tencent Cloud download](https://118.89.182.235/downloads/windows/packages/MoonTVPlus-1.0.10-Windows-x64-portable.zip) · [GitHub download](https://github.com/NingKingStar/nTV/releases/download/windows-nsh-v1.0.10/MoonTVPlus-1.0.10-Windows-x64-portable.zip)
- Starting with 1.0.10, the updater tries Tencent Cloud first for the signed manifest and the ZIP independently. Connection or integrity failures trigger a fresh attempt via GitHub. Both routes serve the same release.
- The app verifies the Ed25519 signature, version, size and SHA-256 before installing into a separate directory. Local write errors, extraction failures or a pre-existing target stop installation.
- In-app installation on 1.0.9 and earlier still requires GitHub. If GitHub is unavailable, download the Tencent Cloud ZIP once, verify it against `SHA256SUMS.txt`, extract all files into a new folder, close the old version and run `moontvplus.exe`. Keep the runtime folder and bundled DLLs. The Windows executable is not Authenticode-signed.
