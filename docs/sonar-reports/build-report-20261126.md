# BempDiff 生产构建报告（2026-11-26）

## 1. 构建结果

| 项 | 值 |
|---|---|
| 版本 | **0.2.2026112601**（`bump_patch.ps1` 自动递增：yyyyMMdd + 当日序号） |
| 安装包 | `C:\BempDiff-out\BempDiff-0.2.2026112601-setup.exe` |
| 大小 | 310.5 MB（≥ 50 MB，非截断 stub） |
| SHA256 | `7DFB50D347C5C0338587D4E2D8D9E420FA8176459E17A37218D925B39B053582` |
| blockmap | `C:\BempDiff-out\BempDiff-0.2.2026112601-setup.exe.blockmap`（0.3 MB） |
| 打包器 | electron-builder 24.13.3 / NSIS 3.0.4.1 / Electron 31.7.7 win32-x64 |
| 日志 | `release/logs/build-1.log`、`C:\BempDiff-out\pack.log`、`C:\BempDiff-out\vitest-targeted.log` |

## 2. 构建步骤执行情况

| 步骤 | 结果 |
|---|---|
| 版本递增（root + dev-shell） | OK → 0.2.2026112601 |
| `npm install`（bempdiff / webui） | up to date |
| dev-shell Electron runtime | present |
| webui `vite build` | 通过，产物镜像到 `release/dist_input/webui` |
| `build_dist_input.ps1` | 通过：bempdiff.jar、cfr.jar、7 个依赖 jar、66.2 MB 最小 JRE、前端 bundle |
| NSIS 磁盘预检补丁 | 已应用（node_modules 模板 + `build/installer.nsh`） |
| electron-builder 首次（输出 D:\release） | **失败**：`Error: can't write 67108864 bytes to output`，D 盘写满，installer 截断在 64 MB |
| electron-builder 重试（输出 C:\BempDiff-out） | **成功**，EXIT=0 |

## 3. 产物一致性校验

- `post_pack_verify.ps1 -ReleaseDir C:\BempDiff-out -Version 0.2.2026112601`：**passed**
  - installer + blockmap 完整
  - 打包内 `bempdiff.jar` SHA256 == `release/dist_input/app/bempdiff.jar`：**True**
  - 打包内 `webui/index.html` == `release/dist_input/webui/index.html`：**True**
  - packaged assets 无多余 bundle（2 个均被引用）
- 安装包不包含旧 jar / 旧前端。

## 4. 环境说明（为何产物在 C 盘）

宿主 D 盘（130 GB）在构建期间被本机并行任务与本次会话日志写满（可用空间从 2.6 GB 降至 0），首次 NSIS 打包因此写失败。重试时将 `TMP/TEMP` 与 electron-builder 输出目录切到 C 盘（可用 5.8 GB），安装包在 C 盘生成并通过全部校验。D 盘 `release/dist_input` 仍保留装配输入，可用于再次打包；生产安装包请取 C 盘路径。

## 5. 交付判定

安装包满足生产部署标准：版本唯一、体积正常、哈希与内部 jar/前端均与本次源码构建一致，`post_pack_verify` 通过。
