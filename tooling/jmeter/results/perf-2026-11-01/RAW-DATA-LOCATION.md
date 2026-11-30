# 原始压测载荷位置（RAW-DATA-LOCATION）

本目录下的 **133 个 `.jtl.gz` 原始结果日志已于 2026-11-30 迁出主仓**，目的是把
工作区体积从 2.2GB 压到约 0.7GB。

## 现在在哪

```
D:\code\otherProjects\BempDiff-evidence\jmeter-results\perf-2026-11-01\<子目录>\*.jtl.gz
```

子目录与库内结构一一对应（`load/baseline` 22、`load/stress` 44、`load/soak` 48、
`load/supplement` 6、`load/probe2` 2、`fix-b1` 11 个），合计 79.2MB。

## 库内保留了什么

**全部人类可读的产物仍在库内**，因此 `docs/性能测试报告.md` 的相对链接不受影响：

- `load/{baseline,stress,supplement,soak}/summary.{json,md}` 等汇总
- `smoke/coverage-matrix-*.md` 覆盖矩阵
- `load/analysis.md` 逐端点阶梯原文
- `probe/*.py`、`probe/HashProbe.java`、`fix-b1/*.json` 等断言与取证脚本

## 怎么恢复 / 校验

```bat
:: 恢复全部原始载荷（覆盖式，幂等）
xcopy /E /I /Y "D:\code\otherProjects\BempDiff-evidence\jmeter-results\perf-2026-11-01" ^
      "D:\code\otherProjects\BempDiff\tooling\jmeter\results\perf-2026-11-01"
```

`.jtl.gz` 已加入 `.gitignore`，恢复后也不会再被提交；若确实需要入库（例如对外取证归档），
需 `git add -f` 显式覆盖忽略规则，并同步更新 `docs/构建产物与清理.md`。

## 为什么不再入库

- 133 个文件 79.2MB，全部是 JMeter 逐请求原始日志，可由 `.jmx` 计划重跑再生；
- 报告、矩阵、结论、脚本均已入库，审计链条完整；
- 每入库一次就永久留在 `.git` 历史里，`.git` 已达 110MB，继续增长会拖慢克隆与 CI。
