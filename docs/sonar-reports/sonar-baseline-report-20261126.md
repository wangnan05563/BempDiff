# BempDiff SonarQube 修复前基线报告

- 项目：BempDiff / 差异化对比工具（projectKey = `bempdiff`）
- 扫描时间：2026-11-26（基线扫描，CE 任务 `94866ae9-5798-4a48-a800-778c6f3657c6`）
- 服务端：SonarQube Community Build 26.1.0.118079（`http://localhost:9000`，内嵌 H2 + ES）
- 扫描器：SonarScanner CLI 8.0.1.6346
- 扫描口径：`sonar-project.properties`，sources = `bempdiff/java_core/src`（73 个 `.java`），binaries = `release/java_core/out`（JDK 25 `--release 21` 编译产物）
- 原始数据：`release/quality/sonar-baseline-issues.json`

## 1. 总体结果

| 指标 | 数值 |
|---|---|
| OPEN 问题总数 | **111** |
| BLOCKER | 0 |
| CRITICAL | 59 |
| MAJOR | 27 |
| MINOR | 22 |
| INFO | 3 |
| BUG | 5 |
| CODE_SMELL | 106 |
| VULNERABILITY | 0 |

## 2. 规则分布（Top 12）

| 规则 | 问题数 | 主要含义 |
|---|---:|---|
| java:S1192 | 46 | 字符串字面量重复，应提取常量 |
| java:S3776 | 13 | 认知复杂度过高，方法需拆分 |
| java:S135 | 7 | 循环体内 continue/break 过多 |
| java:S1104 | 7 | 公有可变字段，需封装 |
| java:S3457 | 6 | 日志/字符串拼接应使用参数化占位 |
| java:S3358 | 6 | 嵌套三元表达式难以阅读 |
| java:S1659 | 4 | 单条语句声明多个变量 |
| java:S3078 | 3 | volatile 数组/集合语义无效 |
| java:S6541 | 3 | 方法承担多个职责（Brain Method） |
| java:S1172 | 2 | 未使用的方法参数 |
| java:S1168 | 2 | 返回 null 的数组/集合语义风险 |
| java:S1181 | 2 | 捕获 Throwable/Error 范围过宽 |

其余规则各 1 条：S5869、S1871、S2147、S3077、S1141、S1130、S1128、S1117、S5855、S106。

## 3. 文件热点

| 文件 | 问题数 |
|---|---:|
| server/BempServer.java | 47 |
| server/ReviewStatusCalculator.java | 12 |
| diff/ApiCompat.java | 11 |
| diff/ImpactAnalyzer.java | 9 |
| Main.java | 6 |
| server/ReviewStore.java | 5 |
| ai/HttpAiAnalyzer.java | 4 |
| server/PreflightService.java | 4 |
| decompile/Decompiler.java | 3 |
| parse/PackageParser.java | 3 |
| server/DiagBundle.java | 3 |
| 其余 4 个文件各 1 条 | 4 |

## 4. 维度覆盖说明

| 维度 | 本次可验证结论 |
|---|---|
| 代码规范 | 111 条中规范类问题占绝大多数（S1192/S1659/S3457/S3358/S106 等） |
| 潜在 Bug | 5 条 BUG（含 S2147、S3078、S1181 等），已纳入修复 |
| 安全漏洞 | 报告 0 条 VULNERABILITY；源码 text & secrets 传感器对 73 个文件完成扫描 |
| 性能问题 | 通过 S3776/S6541 复杂度与循环结构（S135）识别并重构 |
| 代码复杂度 | S3776 13 条、S6541 3 条，集中在 BempServer/ApiCompat/ImpactAnalyzer |

## 5. 口径限制（如实记录）

1. **Security Hotspots 无法枚举**：当前 token 仅有 provisioning + scan 权限，`/api/hotspots/search` 返回 403；本轮无法给出 hotspot 明细，报告中安全维度以 VULNERABILITY（0）与 secrets 扫描结果为准。
2. **质量门禁**：基线阶段 `qualitygates/project_status` 权限受限；修复后已可读取（见修复后报告）。
3. **覆盖率**：项目使用自建 `TestRunner`（非 JUnit/JaCoCo 链路），扫描未注入覆盖率数据，`new_coverage` 为 0。
