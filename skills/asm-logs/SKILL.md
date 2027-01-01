---
name: asm-logs
description: 严格只读：查看指定服务的本机运行日志（含 errLogFile），按首条致命错与最终失败双摘要排障并强制脱敏。
---

# 查看日志与启动排障（asm-logs）

按 [../asm-init/references/core.md](../asm-init/references/core.md) 定位并读取当前项目的 `_asm-core/services.json`（不存在则提示先执行 `/asm-init` 或 `$asm-init`）；若存在 `_asm-core/rules/logs.md` 则一并遵循。本入口**严格只读**，不启停服务、不修改清单或业务代码。

支持命令式与自然语言：`/asm-logs <target> [lines]`、`/asm-logs error <target>`、“查看 api 最近 200 行日志”、“排查企业端启动失败原因”。

## 执行步骤
1. 按公共匹配优先级解析目标，按确定性 `<project-hash>` 定位本机状态目录下的 `<serviceId>.state.json`、`<serviceId>.log` 与可选 `errLogFile`（`<serviceId>.err.log`）。
2. 默认读取最近 100 行（按用户指定行数调整）；当请求 `error` 或排查启动失败时，同时检索 `logFile` 与 `errLogFile`，优先提取**首条致命错（`firstFatalError`）**（如 `IncompatibleClassChangeError`、`NoSuchMethodError`、`ClassNotFoundException`、`BindException`、`OutOfMemoryError`）并附日志末尾最终失败原因与退出状态（证据不足时如实说明，不编造建议、不自动改代码或配置）。
3. 若用户同时关心服务是否可用，按需补充探测端口监听（`port_listening`）或健康端点（`ready`）。
4. 所有输出展示前必须执行强制脱敏（隐藏 Token、密码、Secret、JDBC/URL 凭据与私钥）。
