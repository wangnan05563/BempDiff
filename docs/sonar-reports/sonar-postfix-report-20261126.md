# BempDiff SonarQube 修复后复扫报告

- 项目：BempDiff / 差异化对比工具（projectKey = `bempdiff`）
- 扫描时间：2026-11-26 22:00（第 4 轮，CE 任务 `66866f6f-6bc1-47ae-9208-e47be42cca69`）
- CE 结果：`SUCCESS`，analysisId = `9dbbb113-eec7-4689-ab3e-57a18f82e07b`
- 扫描器/服务端：SonarScanner 8.0.1.6346 / SonarQube Community Build 26.1.0.118079
- 数据：`release/quality/sonar-postfix-all-issues.json`、`release/logs/sonar-scan-4.log`

## 1. 问题清零结果

| 状态 | 数量 |
|---|---:|
| OPEN / CONFIRMED / REOPENED | **0** |
| 历史累计问题（全部 CLOSED / FIXED） | 125 |
| 基线问题（111）现状 | 全部 CLOSED / FIXED |

按 `componentKeys=bempdiff` 查询：
- `statuses=OPEN,CONFIRMED,REOPENED` → total = **0**
- 全部状态 → total = 125，`CLOSED: 125`、`resolution=FIXED: 125`

> 125 = 基线 111 + 迭代修复中暴露的 14 条（含 S3398、S1168、S1181、S5869、S5855 等）。

## 2. 五个维度复核

| 维度 | 结果 |
|---|---|
| 代码规范（S1192/S1659/S3457/S3358/S106 等） | 0 OPEN |
| 潜在 Bug（S2147/S3078/S1181/S3077 等） | 0 OPEN |
| 安全漏洞（VULNERABILITY） | 0 条；text & secrets 传感器完成 73 个源文件扫描 |
| 性能/复杂度（S3776/S6541/S135） | 0 OPEN，复杂方法已拆分 |
| 重复/坏味道 | 0 OPEN；新代码重复率 0.697% |

## 3. 质量门禁

`/api/qualitygates/project_status?projectKey=bempdiff`：

| 条件 | 阈值 | 实际 | 状态 |
|---|---|---:|---|
| new_coverage | ≥ 80% | 0.0% | **ERROR** |
| new_duplicated_lines_density | ≤ 3% | 0.697% | OK |
| new_violations | ≤ 0 | 0 | OK |

结论：**新增违规为 0**，门禁唯一失败项是覆盖率。项目测试由自建 `TestRunner` 驱动，未接入 JaCoCo/JUnit 覆盖率链路，故 `new_coverage` 无数据；这不是代码质量问题。

## 4. 口径限制

- `/api/hotspots/search` 仍返回 403（token 无 Browse 权限），无法输出 Security Hotspot 明细。
- 覆盖率需引入 JaCoCo agent 才有数值；本轮未改造测试运行器。

## 5. 结论

代码规范、Bug、安全、性能、复杂度五个维度在本轮扫描中均为 **0 OPEN**，达到“问题清零”目标；质量门禁仅覆盖率一项因工具链缺数未达标，新增违规与重复率均通过。
