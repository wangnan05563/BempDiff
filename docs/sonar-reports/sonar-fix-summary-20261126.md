# BempDiff SonarQube 修复记录摘要

- 日期：2026-11-26
- 范围：`bempdiff/java_core/src` 全部 73 个 Java 源文件
- 收敛过程：**111 OPEN → 32 → 3 → 0 OPEN**（共 4 轮扫描、3 批修复）
- 代码改动：15 个文件，`+1017 / -674` 行（`git diff --stat`）
- 原则：优先代码重构；仅对契约固定/框架误报保留 `NOSONAR`，且逐条写明理由；安全类规则不做抑制

## 1. 按文件修复内容

| 文件 | 基线问题 | 主要修复动作 |
|---|---:|---|
| `server/BempServer.java` | 47 | 新增 25 个常量（KEY_*/MSG_*/LEVEL_*/EXT_*/AI_USAGE_* 等）替换重复字面量；token 校验拆为 header/cookie/query 三段；`handleInsights` 拆为 payload/keys/summary 方法；`impactJson` 拆为 item/normalize/callers；新增 `fileKeyForClass`、`queryInt`、`cleanupSystemTemp`、`maxCompatLevel`；日志拼接改 Supplier 形式；`catch Throwable` 保留并注明 Error 场景 |
| `server/ReviewStatusCalculator.java` | 12 | 提取 KEY_* 状态常量；`summarize` 重构为 `Aggregate` 嵌套类，`countHunks`/`longValue` 迁入；`normalizeStatus` 使用状态常量 |
| `diff/ApiCompat.java` | 11 | `Result` 字段私有化 + getter + `increment`；`analyze` 拆为 `analyzeUnit`/`collectAll`/`diffClass`；`extractApis` 返回 `Optional`；匿名 `TreeScanner` 抽为 `ApiScanner` 嵌套类 |
| `diff/ImpactAnalyzer.java` | 9 | `Result` 计数私有化 + `count()`；`analyze` 拆为 `collectSources`/`collectTargets`/`scanSource`/`mentions`/`buildItem`；`collectTargets` 再拆 `mergeCompatEntries`/`mergeDeletedClasses`/`classifyUnit`；`buildItem` 拆 `isDeleted`/`riskOf`/`reasonOf`；清理无用 import/Locale |
| `Main.java` | 6 | `ci` 拆为 `printCiVerdict`/`writeCiJson`/`buildCiStats`/`buildCiEntries`/`buildCiAi`/`buildCiApiCompat`/`buildCiImpact`/`putIfPresent`；`catch Throwable` 改 `Exception \| LinkageError`；`main` 去掉 `throws Exception` |
| `server/ReviewStore.java` | 5 | 增加 schemaVersion/jobId/files 常量与 `emptyDocument()`；`MalformedInputException` 改为 `IOException` + `instanceof`；`pruneOldReviews` 抽 `sizeOrZero`/`modifiedOrMax` |
| `ai/HttpAiAnalyzer.java` | 4 | usage 字段改 `AtomicLong`/`AtomicInteger`；`extractLong` 循环合并为单 `break` |
| `server/PreflightService.java` | 4 | 抽 `readinessLevel`/`inspectPath`/`storeStats`/`cachedStats`/`accumulateEntry`/`depthOf`；重写 `inspect` 与 `inspectArchive` |
| `decompile/Decompiler.java` | 3 | 新增 `DOWNGRADE_PREFIX` 常量；抽 `moveAtomically` 消除嵌套 try；`javap` 路径改用 `JAVAP` 常量 |
| `parse/PackageParser.java` | 3 | `classify` 改用 `ARCHIVE_EXT`/`JSP_EXT`/`CONFIG_EXT`/`OFFICE_EXT`/`HTML_EXT`/`STATIC_EXT` 集合 + `endsWithAny`；`layerForEntry` 合并分支；兼容参数保留并注明 `NOSONAR(S1172)` |
| `server/DiagBundle.java` | 3 | 新增 `JSON_FIELD_END`；Bearer 正则改 `(?i)+[A-Z0-9...]`；删除 `P_CRED_KV` 冗余 apikey 分支 |
| `ai/context/ProjectContext.java` | 1 | 新增 `KEY_ANALYZED_FILES` 常量 |
| `ai/context/ProjectContextService.java` | 1 | `catch` 收敛为 `Exception`（去掉 Error 分支） |
| `server/JobStore.java` | 1 | `volatile Consumer` 改 `AtomicReference` |
| `unpack/NestedUnpacker.java` | 1 | 参数 `budget` 改名 `totalBudget` 消除变量遮蔽 |

> 第二轮复扫后仅剩 `BempServer` 3 处 S1192（jobId/impact/breaking），补入 `KEY_JOB_ID`/`CAT_IMPACT`/`CAT_BREAKING` 后第四轮清零。

## 2. 修复过程中处理的事故

1. `maxCompatLevel` 助手因 `old_string` 重复匹配被插入 6 份，已按行号删除多余副本并重新编译通过。
2. `PreflightService.normalizeIgnores` 签名行一度与后续代码粘连，已修复换行并编译通过。
3. 一次同参数 `Edit` 空转（old/new 相同）为 no-op，未损坏文件。

## 3. 验证证据

| 项 | 结果 | 日志 |
|---|---|---|
| 核心编译（JDK25 `--release 21`） | EXIT=0（仅 unchecked 告警） | `release/logs/compile-1..8.log` |
| 第四轮 SonarQube 扫描 | CE SUCCESS，0 OPEN | `release/logs/sonar-scan-4.log` |
| Java 全量测试 | 504/504 通过（首轮 502/504 为两次服务启动握手竞态，隔离与复跑均通过） | `release/logs/test-full.log`、`test-full2.log`、`test-compareflow-alone.log` |
| 前端检查链 | 10/10 脚本通过；定向 59 用例通过；全量 Vitest 因宿主磁盘/CPU 占满未完成全量重跑 | `release/logs/webui-checks.log`、`C:\BempDiff-out\vitest-targeted.log` |
| 生产构建 | 0.2.2026112601 安装包 310.5 MB，`post_pack_verify` 通过 | `release/logs/build-1.log`、`C:\BempDiff-out\pack.log` |

## 4. 残留说明

- **security hotspots**：token 无 Browse 权限，`/api/hotspots/search` 403，无法枚举；扫描本身已完成 secrets/text 分析。
- **覆盖率门禁**：自建 TestRunner 未接入 JaCoCo，`new_coverage=0.0`，质量门仅此一项 ERROR；`new_violations=0`、重复率 0.697% 均达标。
