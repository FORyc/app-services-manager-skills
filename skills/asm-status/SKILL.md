---
name: asm-status
description: 严格只读：列出项目服务清单、查询运行/就绪状态与 RSS 内存/监听端口，或核对工具环境与运行中实例的实际参数。
---

# 查看服务清单、状态与环境（asm-status）

按 [../asm-init/references/core.md](../asm-init/references/core.md) 定位并读取当前项目的 `_asm-core/services.json`（不存在则提示先执行 `/asm-init` 或 `$asm-init`）；若存在 `_asm-core/rules/status.md` 则一并遵循。本入口**严格只读**，不修改清单与业务代码，不启停或构建任何服务。

支持命令式与自然语言：`/asm-status`（列出全部服务与状态）、`/asm-status <target>`（查单服务状态与就绪）、`/asm-status env <target>`（查工具路径与参数）。

## 执行步骤
1. 按确定性 `<project-hash>` 定位本机状态目录；无目标时列出全部服务键、`type`、`modulePath`、`description`、`aliases`、跨会话核验状态（`running` / `not_running` / `unknown`），以及运行中受管服务的 **PID、RSS 内存占用与监听端口**（若可探测）。
2. 指定目标时按公共匹配优先级解析；报告进程状态、PID、RSS 内存、日志路径（含 `errLogFile`）。用户询问“是否就绪”时，按 `port`/`healthPath`/`readyPattern` 分层探测 `port_listening` 或 `ready` 并注明依据。
3. 请求 `env` 或查看参数时，核验有效工具路径、来源（服务覆盖 / 项目默认 / 原生发现）及下次启动参数：对 `idea-run` 服务显式标明参数实时来自 `entry.file`（展示脱敏后的 `ACTIVE_PROFILES`、`VM_PARAMETERS` 与额外 `jvmArgs`）；仅在用户明确要求查“运行中实际参数”且归属已核实时定向查询（Java 用同 JDK 的 `jcmd <pid> VM.command_line`，Node 查实际业务子进程），输出前强制脱敏。
