---
name: asm-logs
description: 严格只读：查看指定服务的本机运行日志、自动提取启动失败关键错误行并强制脱敏。
---

# 查看日志与启动排障（asm-logs）

按 [../asm-init/references/core.md](../asm-init/references/core.md) 定位并读取当前工作树的 `_asm-core/services.json`（不存在则提示先执行 `/asm-init` 或 `$asm-init`）；若存在 `_asm-core/rules/logs.md` 则一并遵循。本入口**严格只读**，不启停服务、不修改配置。

支持命令式与自然语言：`/asm-logs <target> [lines]`、`/asm-logs error <target>`、“查看 api 最近 200 行日志”、“排查企业端启动失败原因”。

## 执行步骤
1. 按公共匹配优先级解析目标，定位本机状态目录下的 `<serviceId>.log` 与 `<serviceId>.state.json`。
2. 默认读取最近 100 行（按用户指定行数调整）；当请求 `error` 或排查启动失败时，优先提取日志末尾的关键异常/报错行并附退出状态与可能原因（证据不足时如实说明，不编造建议、不自动改配置）。
3. 若用户同时关心服务是否可用，按需补充探测端口监听（`port_listening`）或健康端点（`ready`）。
4. 所有输出展示前必须执行强制脱敏（隐藏 Token、密码、Secret、JDBC/URL 凭据与私钥）。
