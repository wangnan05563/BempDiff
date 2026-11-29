# BempDiff 测试执行报告（2026-11-26）

## 1. Java 单元/集成测试

命令：`release/java_core/test_out` + `TestRunner`（JDK25 `--release 21` 编译），53 个测试类。

| 轮次 | 结果 | 耗时 | 日志 |
|---|---|---:|---|
| 第 1 轮全量 | 502/504 通过，2 失败 | 286 s | `release/logs/test-full.log` |
| 第 2 轮全量 | **504/504 通过** | 469 s | `release/logs/test-full2.log` |
| 隔离复跑 `ServerCompareFlowTest` | **3/3 通过** | 4.7 s | `release/logs/test-compareflow-alone.log` |

第 1 轮 2 个失败均为 `ServerCompareFlowTest#testEntryExportReportFlow` / `testFolderCompareAndFileOp`，报 `HTTP/1.1 header parser received no bytes`；隔离运行与完整复跑均通过，定位为服务启动瞬间的 TCP 就绪握手竞态（测试夹具 `awaitPort` 仅探测端口可连，未等 HTTP 路由就绪），非本次代码重构引入。

覆盖的集成面：`ServerApiHttpTest`（真实 HTTP + 鉴权/CSRF）、`ServerAuthTest`、`ServerCompareFlowTest`（提交→轮询→entry→export→report→file info 全链路）、`ServerStaticAndConfigTest`、`MainCliTest`、`ReviewStoreTest`、`PreflightServiceTest` 等。

## 2. 前端（Vue3 / Vitest / jsdom）

| 项 | 结果 | 日志 |
|---|---|---|
| `npm test`（报表按钮冒烟） | EXIT=0 | `release/logs/webui-checks.log` |
| `npm run check:tokens` | TOKEN_REGISTRY_OK（6 主题/36 CSS 变量） | 同上 |
| `check:components` | 初次 FAIL（`DiffTree.vue` 硬编码 `#fff`），改为 `var(--bs-white)` 后 **OK（files=12 hex=0）** | 同上 |
| `check:theme-boot` / `theme-matrix` / `theme-switch` / `theme-system` | 全部 EXIT=0（6 主题、AA 对比度） | 同上 |
| `check:review` / `review-tree` / `review-notes` | 全部 EXIT=0（PASS 20/20、53/53） | 同上 |
| 定向回归 4 个 spec（diff_line_select、tree_filter_bar、dir_tree、compare_failed_state） | **4 文件 / 59 用例通过** | `C:\BempDiff-out\vitest-targeted.log` |
| `vite build`（生产前端） | 通过（随 `build_dist_input.ps1` 装配 dist_input/webui） | `release/logs/build-1.log` |

**全量 Vitest 未完成（如实记录）**：`vitest run --no-file-parallelism` 首轮因宿主 D 盘被本机其他任务写满而中途中止（EXIT=-1，已跑 10 个文件全部通过）；第二轮串行仅完成 2 个文件、并行模式完成 9 个文件（均无失败）后，宿主 CPU 持续 100%、D 盘仅剩 14 MB，为不阻塞生产构建而终止。前端源码本轮仅改 1 行 CSS token（已由定向用例与组件 token 检查覆盖），但**不能宣称 450 用例全量重跑通过**。

## 3. 端到端/打包验证

| 项 | 结果 |
|---|---|
| `post_pack_verify.ps1` | **passed**：installer + blockmap 完整；packaged webui 2 个 bundle 与源一致；assets 无多余 bundle |
| 打包内 jar 哈希 vs 新构建 jar | **一致** |
| 打包内 webui index.html vs 源 dist_input | **一致** |
| 安装包 | `C:\BempDiff-out\BempDiff-0.2.2026112601-setup.exe`，310.5 MB，SHA256 `7DFB50D347C5C0338587D4E2D8D9E420FA8176459E17A37218D925B39B053582` |

## 4. 结论与缺口

- Java 全量：**504/504 通过**。
- 前端检查链：**10/10 脚本通过**（含修复后的组件 token 检查）；定向 59 用例通过。
- 前端全量 Vitest：**未完成全量重跑**，原因是宿主磁盘/CPU 被并行任务占满，非代码失败。
- E2E 打包门禁：**通过**。
